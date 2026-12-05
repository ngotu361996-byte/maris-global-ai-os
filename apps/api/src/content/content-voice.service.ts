import { BadRequestException, HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { Readable } from 'node:stream';
import { and, eq, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  AZURE_SPEECH,
  AZURE_SPEECH_SECRET_NAME,
  azureSsml,
  azureStyleOf,
  ELEVENLABS,
  ELEVENLABS_SECRET_NAME,
  type AzureVoiceStyle,
  createItemSchema,
  DUB_LIMITS,
  dubSubtitleSchema,
  SUBTITLE_LANGUAGE_LABEL,
  VOICE_DEFAULT_STYLE,
  VOICE_INFO,
  VOICE_ROTATION,
  VOICEOVER_LIMITS,
  voiceoverSchema,
  assemblyVoiceSchema,
  type AssemblyVoiceInput,
  scenesResultSchema,
  storyboardCuts,
  storyboardLineHint,
  STORYBOARD_VOICE_STYLE,
  storyboardVoiceSchema,
  storyboardReadSchema,
  storyboardSlots,
  type StoryboardReadInput,
  type StoryboardReadResponse,
  type StoryboardVoiceInput,
  type StoryboardVoiceResponse,
  type DubResponse,
  type DubSubtitleInput,
  type SubtitleLanguage,
  type Voice,
  type VoiceoverInput,
  type VoiceoverResponse,
} from '@maris/contracts';
import { baseUrlFor } from '../ai/adapters';
import type { ProviderRow } from '../ai/ai-router.service';
import { AiProvidersService } from '../ai/ai-providers.service';
import type { Ctx } from '../ai/chat.service';
import { ControlService } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { assertAllowedProviderUrl } from '../ai/url-guard';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentService } from './content.service';
import { layDub, samplesOf, trimSilence, wavFile } from './dub-audio';
import { WorkerJobsService } from '../devices/worker-jobs.service';

const { aiProviderCalls, contentItems, contentItemVersions, contentSubtitles } = schema;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
/** Voice-overs are tagged so they can be found, and so auto can take the next voice in turn. */
const VOICE_TAG = 'ai-voice';
const TEXT_KINDS = new Set(['text', 'ad', 'other']);

/**
 * AI voice-over (spec Part 12: giọng đọc AI). A text item's current version is read aloud by an
 * OpenAI voice and saved as a new audio item in draft, linked to the text it reads and to that
 * text's sources, so a person approves it before a video uses it. The call goes through the
 * Emergency Stop and the Cost Governor and is recorded with the other AI calls. On auto, voices
 * take turns between female and male, so a channel does not sound the same in every video.
 */
@Injectable()
export class ContentVoiceService {
  private readonly logger = new Logger('ContentVoice');
  /** The ElevenLabs model in use: the newest until ElevenLabs refuses it (Sprint 117). */
  private elevenModel: string = ELEVENLABS.model;

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly providers: AiProvidersService,
    private readonly governor: CostGovernorService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly jobs: WorkerJobsService,
  ) {}

  async voiceover(ctx: Ctx, itemId: string, raw: VoiceoverInput): Promise<VoiceoverResponse> {
    const body = voiceoverSchema.parse(raw);
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const item = await this.content.itemIn(tx, ctx, itemId);
      if (!TEXT_KINDS.has(item.kind))
        throw bad('VOICE_NOT_TEXT', 'Chỉ đọc được mục văn bản (bài viết, quảng cáo, kịch bản)');
      const [version] =
        item.currentVersion > 0
          ? await tx
              .select()
              .from(contentItemVersions)
              .where(
                and(
                  eq(contentItemVersions.itemId, item.id),
                  eq(contentItemVersions.version, item.currentVersion),
                ),
              )
          : [];
      const text = version?.body?.trim() ?? '';
      if (!text) throw bad('VOICE_NO_TEXT', 'Mục này chưa có nội dung để đọc');
      if (text.length > VOICEOVER_LIMITS.maxChars)
        throw bad(
          'VOICE_TEXT_TOO_LONG',
          `Nội dung dài ${text.length} ký tự, giọng đọc nhận tối đa ${VOICEOVER_LIMITS.maxChars}. Tách thành nhiều đoạn.`,
        );
      const { provider, apiKey, voiceId } = await this.engine(tx, ctx, body.voice, item.language);
      let voice: Voice;
      if (body.voice === 'auto') {
        const [{ n }] = (await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(contentItems)
          .where(
            and(
              eq(contentItems.tenantId, ctx.tenantId),
              sql`${VOICE_TAG} = ANY(${contentItems.tags})`,
            ),
          )) as [{ n: number }];
        voice = VOICE_ROTATION[n % VOICE_ROTATION.length]!;
      } else voice = body.voice;
      return { item, version: version!, text, provider, apiKey, voiceId, voice };
    });

    const language = plan.item.language === 'en' ? 'en' : 'vi';
    const style = body.style || VOICE_DEFAULT_STYLE[language];
    const started = Date.now();
    let audio: Buffer;
    try {
      audio = await this.speak(plan.provider, plan.apiKey, plan.voiceId, {
        model: VOICEOVER_LIMITS.model,
        voice: plan.voice,
        input: plan.text,
        speed: body.speed,
        instructions: speedHint(style, body.speed, language),
        azureStyle: azureStyleOf(plan.voice, body.style),
        response_format: 'mp3',
      });
    } catch (e) {
      const err = e instanceof VoiceError ? e : new VoiceError('UPSTREAM', String(e));
      const provider = plan.provider;
      if (provider)
        await this.db.withContext(ctx, async (tx) => {
          await tx.insert(aiProviderCalls).values({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            contentItemId: plan.item.id,
            providerId: provider.id,
            model: VOICEOVER_LIMITS.model,
            outcome: err.code === 'TIMEOUT' ? 'timeout' : 'error',
            errorCode: err.code,
            latencyMs: Date.now() - started,
          });
        });
      this.logger.warn(`voice-over on ${provider?.id ?? 'azure'} failed: ${err.code}`);
      throw new HttpException(
        { code: 'VOICE_PROVIDER_ERROR', message: `Không tạo được giọng đọc: ${err.message}` },
        502,
      );
    }
    const latencyMs = Date.now() - started;
    const model = speechModel(plan.provider, plan.voice, this.elevenModel);
    const costUsd =
      Math.round(plan.text.length * speechPrice(plan.provider, plan.voice)) / 1_000_000;

    const name = `giong-doc-${plan.voice}.mp3`;
    const file = await this.content.receiveFile(ctx, name, Readable.from([audio]));
    try {
      if (file.type.kind !== 'audio')
        throw new HttpException(
          { code: 'VOICE_PROVIDER_ERROR', message: 'Dịch vụ giọng đọc không trả về âm thanh' },
          502,
        );
      const saved = await this.db.withContext(ctx, async (tx) => {
        if (plan.provider) {
          await tx.insert(aiProviderCalls).values({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            contentItemId: plan.item.id,
            providerId: plan.provider.id,
            model,
            outcome: 'ok',
            costUsd: String(costUsd),
            latencyMs,
          });
          await this.governor.afterSpend(tx, ctx.tenantId);
        }
        const title = (
          body.title ??
          `${plan.item.title} · Giọng đọc ${VOICE_INFO[plan.voice].label.split(' ')[0]}`
        ).slice(0, 200);
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title,
            kind: 'audio',
            language: plan.item.language,
            market: plan.item.market,
            platform: plan.item.platform,
            folderId: plan.item.folderId,
            tags: [VOICE_TAG, plan.voice],
          }),
          plan.item.id,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: plan.version.sourceAssetIds,
          workerJobId: null,
          note: `Giọng đọc AI ${VOICE_INFO[plan.voice].label}, tốc độ ${body.speed}×, đọc phiên bản ${plan.version.version} của “${plan.item.title}” (${model})`,
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'content.voiceover.created',
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            fromItemId: plan.item.id,
            fromVersion: plan.version.version,
            providerId: plan.provider?.id ?? null,
            model,
            voice: plan.voice,
            speed: body.speed,
            chars: plan.text.length,
            costUsd,
            sha256: file.sha256,
          },
          ip: ctx.ip,
        });
        await file.staged.commit();
        return item;
      });
      return {
        itemId: saved.id,
        title: saved.title,
        voice: plan.voice,
        speed: body.speed,
        chars: plan.text.length,
        costUsd,
      };
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  /**
   * Dubbing (Sprint 56): every line of a ready subtitle is read aloud on its own and laid at the
   * time of its cue, so the voice follows the video. The track is saved as an audio item in draft,
   * with the video as its source; a video job then uses it like any voice-over.
   */
  async dub(ctx: Ctx, subtitleId: string, raw: DubSubtitleInput): Promise<DubResponse> {
    const body = dubSubtitleSchema.parse(raw);
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const [sub] = await tx
        .select()
        .from(contentSubtitles)
        .where(
          and(eq(contentSubtitles.id, subtitleId), eq(contentSubtitles.tenantId, ctx.tenantId)),
        );
      if (!sub)
        throw new HttpException({ code: 'NOT_FOUND', message: 'Không tìm thấy phụ đề' }, 404);
      const asset = await this.content.assetIn(tx, ctx, sub.assetId);
      if (asset.rightsStatus === 'restricted' || asset.archivedAt)
        throw bad('DUB_SOURCE_BLOCKED', 'Tệp gốc không được dùng hoặc đã lưu trữ');
      if (sub.status !== 'ready' || sub.cues.length === 0)
        throw bad('DUB_NOT_READY', 'Phụ đề chưa sẵn sàng hoặc chưa có dòng nào');
      const cues = sub.cues.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }));
      const chars = cues.reduce((n, c) => n + c.text.length, 0);
      if (cues.length > DUB_LIMITS.maxCues)
        throw bad(
          'DUB_TOO_LONG',
          `Phụ đề có ${cues.length} dòng, lồng tiếng nhận tối đa ${DUB_LIMITS.maxCues} dòng một lần`,
        );
      if (chars > DUB_LIMITS.maxChars)
        throw bad(
          'DUB_TOO_LONG',
          `Phụ đề dài ${chars} ký tự, lồng tiếng nhận tối đa ${DUB_LIMITS.maxChars}`,
        );
      if (cues.at(-1)!.start > DUB_LIMITS.maxSec)
        throw bad(
          'DUB_TOO_LONG',
          `Lồng tiếng nhận phụ đề dài tối đa ${DUB_LIMITS.maxSec / 60} phút`,
        );
      const { provider, apiKey, voiceId } = await this.engine(tx, ctx, body.voice, sub.language);
      let voice: Voice;
      if (body.voice === 'auto') {
        const [{ n }] = (await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(contentItems)
          .where(
            and(
              eq(contentItems.tenantId, ctx.tenantId),
              sql`${VOICE_TAG} = ANY(${contentItems.tags})`,
            ),
          )) as [{ n: number }];
        voice = VOICE_ROTATION[n % VOICE_ROTATION.length]!;
      } else voice = body.voice;
      return { sub, asset, cues, chars, provider, apiKey, voiceId, voice };
    });

    const language =
      (plan.sub.language && SUBTITLE_LANGUAGE_LABEL[plan.sub.language as SubtitleLanguage]) || null;
    return this.read(ctx, plan, {
      language: plan.sub.language,
      style: body.style,
      tags: ['dub'],
      sourceAssetIds: [plan.sub.assetId],
      action: 'content.dub.created',
      title: (voice) =>
        body.title ??
        `${plan.asset.title} · Lồng tiếng${language ? ` ${language}` : ''} (${voice})`,
      note: (label, model) =>
        `Lồng tiếng AI ${label} theo phụ đề “${plan.sub.title}” (bản sửa ${plan.sub.revision}, ${plan.cues.length} dòng, ${model})`,
      metadata: {
        subtitleId: plan.sub.id,
        subtitleRevision: plan.sub.revision,
        assetId: plan.sub.assetId,
      },
    });
  }

  /**
   * The voice of an assembly (Sprint 109): the lines AI wrote for each part, checked by a person,
   * each read at the time its part shows. Saved like a dub: an audio item in draft whose sources
   * are the videos of the parts, chosen as the voice of the assembly.
   */
  async assemblyVoice(ctx: Ctx, raw: AssemblyVoiceInput): Promise<DubResponse> {
    const body = assemblyVoiceSchema.parse(raw);
    const cues = body.lines
      .filter((l) => l.text)
      .map((l) => ({ start: l.startSec, end: l.endSec, text: l.text.replace(/\s+/g, ' ').trim() }));
    const chars = cues.reduce((n, c) => n + c.text.length, 0);
    if (cues.at(-1)!.start > DUB_LIMITS.maxSec)
      throw bad('DUB_TOO_LONG', `Lồng tiếng nhận video dài tối đa ${DUB_LIMITS.maxSec / 60} phút`);
    const sources = [...new Set(body.sourceAssetIds)];
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      for (const id of sources) {
        const asset = await this.content.assetIn(tx, ctx, id);
        if (asset.rightsStatus === 'restricted' || asset.archivedAt)
          throw bad('DUB_SOURCE_BLOCKED', `Video “${asset.title}” không được dùng hoặc đã lưu trữ`);
      }
      const { provider, apiKey, voiceId } = await this.engine(tx, ctx, body.voice, body.language);
      const voice = body.voice === 'auto' ? await this.nextVoice(tx, ctx) : body.voice;
      return { cues, chars, provider, apiKey, voiceId, voice };
    });
    const language = SUBTITLE_LANGUAGE_LABEL[body.language];
    return this.read(ctx, plan, {
      language: body.language,
      style: body.style,
      tags: ['assembly-voice'],
      sourceAssetIds: sources,
      action: 'content.assembly_voice.created',
      title: (voice) => body.title ?? `Lời đọc video dựng · ${language} (${voice})`,
      note: (label, model) =>
        `Lời đọc AI ${label} cho video dựng, ${cues.length} dòng theo từng đoạn (${model})`,
      metadata: { sourceAssetIds: sources, language: body.language },
    });
  }

  /**
   * AI dựng video (Sprint 110): the checked script read with one voice, line after line. Each line
   * is read first; its scenes are then cut to the time it took (`storyboardCuts`), so the parts of
   * the assembly and the voice match. Saved like a dub, with the parts to put in the form.
   */
  async storyboardVoice(ctx: Ctx, raw: StoryboardVoiceInput): Promise<StoryboardVoiceResponse> {
    const body = storyboardVoiceSchema.parse(raw);
    const cues = body.lines.map((l) => ({
      start: 0,
      end: 0,
      text: l.text.replace(/\s+/g, ' ').trim(),
    }));
    const chars = cues.reduce((n, c) => n + c.text.length, 0);
    const sources = [...new Set(body.lines.flatMap((l) => l.scenes.map((s) => s.assetId)))];
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const durations: Record<string, number | null> = {};
      for (const id of sources) {
        const asset = await this.content.assetIn(tx, ctx, id);
        if (asset.rightsStatus === 'restricted' || asset.archivedAt)
          throw bad('DUB_SOURCE_BLOCKED', `Video “${asset.title}” không được dùng hoặc đã lưu trữ`);
        const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', id, 1);
        const result =
          found?.response.status === 'completed'
            ? scenesResultSchema.safeParse(found.response.result)
            : null;
        durations[id] = result?.success ? result.data.durationSec : null;
      }
      const { provider, apiKey, voiceId } = await this.engine(tx, ctx, body.voice, body.language);
      const voice = body.voice === 'auto' ? await this.nextVoice(tx, ctx) : body.voice;
      return { cues, chars, provider, apiKey, voiceId, voice, durations };
    });
    let cut: ReturnType<typeof storyboardCuts> | null = null;
    const metadata: Record<string, unknown> = { sourceAssetIds: sources, language: body.language };
    const language = SUBTITLE_LANGUAGE_LABEL[body.language];
    const made = await this.read(ctx, plan, {
      language: body.language,
      // Read as one flowing narration unless a style is chosen.
      style:
        body.style ??
        (body.language === 'vi' || body.language === 'en'
          ? STORYBOARD_VOICE_STYLE[body.language]
          : null),
      lineHint: (i) =>
        storyboardLineHint(
          cues.map((c) => c.text),
          i,
          body.language === 'vi' ? 'vi' : 'en',
        ),
      tags: ['storyboard-voice'],
      sourceAssetIds: sources,
      action: 'content.storyboard_voice.created',
      title: (voice) => body.title ?? `Lời đọc AI dựng video · ${language} (${voice})`,
      note: (label, model) =>
        `Lời đọc AI ${label} theo kịch bản ${cues.length} câu, cảnh cắt theo thời gian đọc (${model})`,
      metadata,
      place: (seconds) => {
        cut = storyboardCuts(body.lines, seconds, plan.durations);
        metadata.parts = cut.clips.length;
        metadata.totalSec = cut.totalSec;
        return cut.times.map((t) => t.start);
      },
    });
    const done = cut as ReturnType<typeof storyboardCuts> | null;
    return { ...made, clips: done!.clips, times: done!.times, totalSec: done!.totalSec };
  }

  /**
   * AI dựng video, step 2 of the owner's order (Sprint 112): the script read with one voice, line
   * after line, before any scene is picked. Each line then owns a stretch of the video as long as
   * it takes to say (`storyboardSlots`), so the voice is placed now and the scenes picked later are
   * cut to fill those stretches.
   */
  async storyboardRead(ctx: Ctx, raw: StoryboardReadInput): Promise<StoryboardReadResponse> {
    const body = storyboardReadSchema.parse(raw);
    const cues = body.lines.map((l) => ({ start: 0, end: 0, text: l.replace(/\s+/g, ' ').trim() }));
    const chars = cues.reduce((n, c) => n + c.text.length, 0);
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const { provider, apiKey, voiceId } = await this.engine(tx, ctx, body.voice, body.language);
      const voice = body.voice === 'auto' ? await this.nextVoice(tx, ctx) : body.voice;
      return { cues, chars, provider, apiKey, voiceId, voice };
    });
    let placed: (ReturnType<typeof storyboardSlots> & { seconds: number[] }) | null = null;
    const metadata: Record<string, unknown> = { language: body.language };
    const language = SUBTITLE_LANGUAGE_LABEL[body.language];
    const made = await this.read(ctx, plan, {
      language: body.language,
      style:
        body.style ??
        (body.language === 'vi' || body.language === 'en'
          ? STORYBOARD_VOICE_STYLE[body.language]
          : null),
      lineHint: (i) =>
        storyboardLineHint(
          cues.map((c) => c.text),
          i,
          body.language === 'vi' ? 'vi' : 'en',
        ),
      tags: ['storyboard-voice'],
      sourceAssetIds: [],
      action: 'content.storyboard_voice.created',
      title: (voice) => body.title ?? `Lời đọc AI dựng video · ${language} (${voice})`,
      note: (label, model) => `Lời đọc AI ${label} theo kịch bản ${cues.length} câu (${model})`,
      metadata,
      place: (seconds) => {
        placed = { ...storyboardSlots(seconds), seconds: [...seconds] };
        metadata.totalSec = placed.totalSec;
        return placed.times.map((t) => t.start);
      },
    });
    const done = placed as (ReturnType<typeof storyboardSlots> & { seconds: number[] }) | null;
    return { ...made, ...done! };
  }

  /** The voice "auto" gives next: the voices take turns over the tenant's voice tracks. */
  private async nextVoice(tx: Tx, ctx: Ctx): Promise<Voice> {
    const [{ n }] = (await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(contentItems)
      .where(
        and(eq(contentItems.tenantId, ctx.tenantId), sql`${VOICE_TAG} = ANY(${contentItems.tags})`),
      )) as [{ n: number }];
    return VOICE_ROTATION[n % VOICE_ROTATION.length]!;
  }

  /**
   * Reads each line on its own and lays it at its time (Sprint 56; shared since Sprint 109 with
   * the voice of an assembly): one audio item in draft, recorded with the other AI calls.
   */
  private async read(
    ctx: Ctx,
    plan: {
      cues: { start: number; end: number; text: string }[];
      chars: number;
      provider: ProviderRow | null;
      apiKey: string | null;
      voiceId: string | null;
      voice: Voice;
    },
    job: {
      language: string | null;
      style: string | null;
      tags: string[];
      sourceAssetIds: string[];
      action: string;
      title: (voice: string) => string;
      note: (label: string, model: string) => string;
      metadata: Record<string, unknown>;
      /**
       * Where each line goes once it is read (Sprint 110): given the seconds each one takes, the
       * time it starts. Without it, each line goes at its cue's time.
       */
      place?: (seconds: number[]) => number[];
      /** What the voice is told about each line besides the style (Sprint 110). */
      lineHint?: (i: number) => string;
    },
  ): Promise<DubResponse> {
    const { cues } = plan;
    const hintLang = job.language === 'en' ? 'en' : 'vi';
    const style =
      job.style ||
      (job.language === 'vi' || job.language === 'en' || !job.language
        ? VOICE_DEFAULT_STYLE[hintLang]
        : 'Read naturally and clearly, in the language of the text.');
    const started = Date.now();
    const clips: Int16Array[] = new Array(cues.length);
    const fail = async (err: VoiceError): Promise<never> => {
      const provider = plan.provider;
      if (provider)
        await this.db.withContext(ctx, async (tx) => {
          await tx.insert(aiProviderCalls).values({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            providerId: provider.id,
            model: VOICEOVER_LIMITS.model,
            outcome: err.code === 'TIMEOUT' ? 'timeout' : 'error',
            errorCode: err.code,
            latencyMs: Date.now() - started,
          });
        });
      this.logger.warn(`${job.action} on ${provider?.id ?? 'azure'} failed: ${err.code}`);
      throw new HttpException(
        { code: 'VOICE_PROVIDER_ERROR', message: `Không tạo được giọng đọc: ${err.message}` },
        502,
      );
    };
    try {
      let next = 0;
      let stop = false;
      const worker = async () => {
        while (!stop) {
          const i = next++;
          if (i >= cues.length) return;
          const cue = cues[i]!;
          // A line with much to say in little time is asked for at a quicker pace.
          const room = (cues[i + 1]?.start ?? cue.end) - cue.start;
          const quick = !job.place && cue.text.length / Math.max(room, 0.5) > 16;
          try {
            const audio = await this.speak(plan.provider, plan.apiKey, plan.voiceId, {
              model: VOICEOVER_LIMITS.model,
              voice: plan.voice,
              input: cue.text,
              instructions: [
                quick ? speedHint(style, 1.3, hintLang) : style,
                job.lineHint?.(i) ?? '',
              ]
                .join(' ')
                .trim(),
              azureStyle: azureStyleOf(plan.voice, job.style),
              response_format: 'pcm',
            });
            const head = audio.subarray(0, 4).toString('latin1');
            if (head === 'RIFF' || head.startsWith('ID3') || audio.length < 2)
              throw new VoiceError('UPSTREAM', 'Dịch vụ giọng đọc không trả về âm thanh thô (PCM)');
            clips[i] = samplesOf(audio);
          } catch (e) {
            stop = true;
            throw e;
          }
        }
      };
      await Promise.all(
        Array.from(
          {
            length: plan.provider
              ? DUB_LIMITS.parallel
              : VOICE_INFO[plan.voice].eleven
                ? ELEVENLABS.parallel
                : AZURE_SPEECH.parallel,
          },
          worker,
        ),
      );
    } catch (e) {
      await fail(e instanceof VoiceError ? e : new VoiceError('UPSTREAM', String(e)));
    }
    const latencyMs = Date.now() - started;
    const model = speechModel(plan.provider, plan.voice, this.elevenModel);
    const costUsd = Math.round(plan.chars * speechPrice(plan.provider, plan.voice)) / 1_000_000;
    const starts = job.place
      ? job.place(
          clips.map(
            (pcm) => trimSilence(pcm, DUB_LIMITS.sampleRate).length / DUB_LIMITS.sampleRate,
          ),
        )
      : cues.map((c) => c.start);
    const track = layDub(
      cues.map((_, i) => ({ start: starts[i]!, next: starts[i + 1] ?? null, pcm: clips[i]! })),
      DUB_LIMITS.sampleRate,
      DUB_LIMITS.maxSpeed,
    );
    if (track.pcm.length === 0)
      await fail(new VoiceError('UPSTREAM', 'Dịch vụ giọng đọc chỉ trả về khoảng lặng'));

    const file = await this.content.receiveFile(
      ctx,
      `long-tieng-${plan.voice}.wav`,
      Readable.from([wavFile(track.pcm, DUB_LIMITS.sampleRate)]),
    );
    try {
      const saved = await this.db.withContext(ctx, async (tx) => {
        if (plan.provider) {
          await tx.insert(aiProviderCalls).values({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            providerId: plan.provider.id,
            model,
            outcome: 'ok',
            costUsd: String(costUsd),
            latencyMs,
          });
          await this.governor.afterSpend(tx, ctx.tenantId);
        }
        const title = job.title(VOICE_INFO[plan.voice].label.split(' ')[0]!).slice(0, 200);
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title,
            kind: 'audio',
            language: job.language ?? 'vi',
            tags: [VOICE_TAG, plan.voice, ...job.tags],
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: job.sourceAssetIds,
          workerJobId: null,
          note: job.note(VOICE_INFO[plan.voice].label, model),
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: job.action,
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            ...job.metadata,
            providerId: plan.provider?.id ?? null,
            model,
            voice: plan.voice,
            lines: cues.length,
            chars: plan.chars,
            costUsd,
            durationSec: Math.round(track.durationSec * 10) / 10,
            hurried: track.hurried,
            late: track.late,
            sha256: file.sha256,
          },
          ip: ctx.ip,
        });
        await file.staged.commit();
        return item;
      });
      return {
        itemId: saved.id,
        title: saved.title,
        voice: plan.voice,
        lines: cues.length,
        chars: plan.chars,
        costUsd,
        durationSec: Math.round(track.durationSec * 10) / 10,
        hurried: track.hurried,
        late: track.late,
      };
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  /**
   * Who reads: the company's OpenAI provider, or Azure Speech for its Vietnamese voices (Sprint
   * 80). Azure has no provider row: its key is the secret `azure.speech_key`, and what it costs
   * is in the audit record only, not in the Cost Governor.
   */
  private async engine(
    tx: Tx,
    ctx: Ctx,
    voice: Voice | 'auto',
    language: string | null,
  ): Promise<{ provider: ProviderRow | null; apiKey: string | null; voiceId: string | null }> {
    const eleven = voice !== 'auto' ? VOICE_INFO[voice].eleven : undefined;
    if (voice !== 'auto' && eleven) {
      // ElevenLabs (Sprint 117): its key, and the tenant's own voice id where it keeps one.
      const apiKey = await this.vault
        .resolveByName(tx, ctx.tenantId, ELEVENLABS_SECRET_NAME)
        .catch(() => null);
      if (!apiKey)
        throw bad(
          'VOICE_NO_ELEVENLABS_KEY',
          `Chưa có key ElevenLabs. Vào Secret Vault, thêm một secret tên "${ELEVENLABS_SECRET_NAME}" và dán API key của tài khoản ElevenLabs.`,
        );
      const own = eleven.secret
        ? await this.vault.resolveByName(tx, ctx.tenantId, eleven.secret).catch(() => null)
        : null;
      return { provider: null, apiKey, voiceId: own?.trim() || eleven.id };
    }
    if (voice !== 'auto' && VOICE_INFO[voice].azure) {
      if (language && language !== 'vi')
        throw bad(
          'VOICE_LANGUAGE',
          `Giọng ${VOICE_INFO[voice].label.split(' ')[0]} của Azure chỉ đọc tiếng Việt. Hãy chọn một giọng khác cho ngôn ngữ này.`,
        );
      const apiKey = await this.vault
        .resolveByName(tx, ctx.tenantId, AZURE_SPEECH_SECRET_NAME)
        .catch(() => null);
      if (!apiKey)
        throw bad(
          'VOICE_NO_AZURE_KEY',
          `Chưa có key Azure Speech. Vào Secret Vault, thêm một secret tên "${AZURE_SPEECH_SECRET_NAME}" và dán key của tài nguyên Speech.`,
        );
      return { provider: null, apiKey, voiceId: null };
    }
    const enabled = (await this.providers.rows(tx, ctx.tenantId)).filter(
      (p) => p.enabled && p.kind === 'openai',
    );
    if (!enabled.length)
      throw bad(
        'VOICE_NO_PROVIDER',
        'Cần một AI Provider loại OpenAI đang bật (giọng đọc dùng OpenAI). Thêm ở trang AI Provider.',
      );
    const kept = await this.governor.filter(
      tx,
      ctx.tenantId,
      enabled.map((provider) => ({ provider, model: VOICEOVER_LIMITS.model })),
    );
    const provider = kept[0]!.provider;
    const apiKey = provider.secretRef
      ? await this.vault.resolve(tx, ctx.tenantId, provider.secretRef)
      : null;
    return { provider, apiKey, voiceId: null };
  }

  /** One call to the speech service of the voice: OpenAI's provider, ElevenLabs or Azure Speech. */
  private speak(
    provider: ProviderRow | null,
    apiKey: string | null,
    voiceId: string | null,
    payload: {
      model: string;
      voice: Voice;
      input: string;
      speed?: number;
      instructions: string;
      /** The speaking style of an Azure voice that has styles (Sprint 86). */
      azureStyle?: AzureVoiceStyle | null;
      response_format: 'mp3' | 'pcm';
    },
  ): Promise<Buffer> {
    if (provider) return this.speakOpenAi(provider, apiKey, payload);
    if (VOICE_INFO[payload.voice].eleven)
      return this.speakEleven(apiKey ?? '', voiceId ?? '', payload.input, payload.response_format);
    return this.speakAzure(apiKey ?? '', payload.voice, payload.input, {
      speed: payload.speed ?? 1,
      format: payload.response_format,
      style: payload.azureStyle ?? null,
    });
  }

  /**
   * One call to Azure Speech (text to speech REST API): SSML in, sound out. The key is sent only
   * to the configured Azure host. A free (F0) resource takes 20 requests a minute, so a refusal
   * for too many requests is waited out a few times before giving up.
   */
  private async speakAzure(
    apiKey: string,
    voice: Voice,
    text: string,
    opts: { speed: number; format: 'mp3' | 'pcm'; style: AzureVoiceStyle | null },
  ): Promise<Buffer> {
    const base = this.config.AZURE_SPEECH_URL.replace(/\/+$/, '');
    await assertAllowedProviderUrl(base, {
      kind: 'azure-speech',
      allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
    }).catch((e) => {
      throw new VoiceError(
        'UPSTREAM',
        e instanceof Error ? e.message : 'Địa chỉ Azure không hợp lệ',
      );
    });
    const body = azureSsml(VOICE_INFO[voice].azure!, text, opts.speed, opts.style);
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), VOICEOVER_LIMITS.timeoutSec * 1000);
      try {
        const res = await fetch(`${base}/cognitiveservices/v1`, {
          method: 'POST',
          headers: {
            'content-type': 'application/ssml+xml',
            'ocp-apim-subscription-key': apiKey,
            'x-microsoft-outputformat': AZURE_SPEECH.format[opts.format],
            'user-agent': 'maris',
          },
          body,
          signal: ctrl.signal,
          redirect: 'error',
        });
        if (res.status === 429 && attempt < AZURE_SPEECH.retries) {
          await res.arrayBuffer().catch(() => null);
          await new Promise((r) =>
            setTimeout(r, this.config.AI_RETRY_BASE_MS * AZURE_SPEECH.retryFactor * (attempt + 1)),
          );
          continue;
        }
        if (!res.ok)
          throw new VoiceError(
            res.status === 401 || res.status === 403 ? 'AUTH' : 'UPSTREAM',
            res.status === 401 || res.status === 403
              ? `Azure từ chối key (HTTP ${res.status}): kiểm tra key và vùng của tài nguyên Speech`
              : res.status === 429
                ? 'Azure báo quá nhiều yêu cầu (gói miễn phí F0 nhận 20 lần mỗi phút và 500.000 ký tự mỗi tháng). Chờ một phút rồi thử lại, hoặc nâng tài nguyên lên gói S0.'
                : `Azure trả về HTTP ${res.status}`,
          );
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) throw new VoiceError('UPSTREAM', 'Không nhận được âm thanh');
        return buf;
      } catch (e) {
        if (e instanceof VoiceError) throw e;
        if (ctrl.signal.aborted)
          throw new VoiceError(
            'TIMEOUT',
            `Quá ${VOICEOVER_LIMITS.timeoutSec} giây không có phản hồi`,
          );
        throw new VoiceError('UPSTREAM', 'Không kết nối được Azure Speech');
      } finally {
        clearTimeout(timer);
      }
    }
  }

  /**
   * One call to ElevenLabs text to speech (Sprint 117): the text in, sound out, mp3 or raw 24 kHz
   * samples. The key is sent only to the configured ElevenLabs host. Too many requests at once
   * are waited out a few times before giving up. Pace and words of style are not sent: the voice
   * reads in its own way, and a line too long for its time is quickened when laid.
   */
  private async speakEleven(
    apiKey: string,
    voiceId: string,
    text: string,
    format: 'mp3' | 'pcm',
  ): Promise<Buffer> {
    const base = this.config.ELEVENLABS_URL.replace(/\/+$/, '');
    await assertAllowedProviderUrl(base, {
      kind: 'elevenlabs',
      allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
    }).catch((e) => {
      throw new VoiceError(
        'UPSTREAM',
        e instanceof Error ? e.message : 'Địa chỉ ElevenLabs không hợp lệ',
      );
    });
    const url = `${base}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${ELEVENLABS.format[format]}`;
    for (let attempt = 0; ; attempt++) {
      const body = JSON.stringify({
        text,
        model_id: this.elevenModel,
        voice_settings: {
          stability: ELEVENLABS.stability,
          similarity_boost: ELEVENLABS.similarityBoost,
        },
      });
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), VOICEOVER_LIMITS.timeoutSec * 1000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'xi-api-key': apiKey },
          body,
          signal: ctrl.signal,
          redirect: 'error',
        });
        if (res.status === 429 && attempt < ELEVENLABS.retries) {
          await res.arrayBuffer().catch(() => null);
          await new Promise((r) =>
            setTimeout(r, this.config.AI_RETRY_BASE_MS * ELEVENLABS.retryFactor * (attempt + 1)),
          );
          continue;
        }
        if (!res.ok) {
          let said = '';
          try {
            const j = (await res.json()) as {
              detail?: string | { status?: string; message?: string };
            };
            said =
              typeof j.detail === 'string'
                ? j.detail
                : [j.detail?.status, j.detail?.message].filter(Boolean).join(': ');
          } catch {
            /* not JSON */
          }
          said = said.slice(0, 200);
          // The newer model refused (not offered to this account, or not for this language):
          // the older one from now on.
          if (
            (res.status === 400 || res.status === 404 || res.status === 422) &&
            /model/i.test(said) &&
            this.elevenModel !== ELEVENLABS.fallbackModel
          ) {
            this.logger.warn(
              `ElevenLabs refused ${this.elevenModel}; using ${ELEVENLABS.fallbackModel}`,
            );
            this.elevenModel = ELEVENLABS.fallbackModel;
            continue;
          }
          const auth = res.status === 401 || res.status === 403;
          throw new VoiceError(
            auth && !/quota/i.test(said) ? 'AUTH' : 'UPSTREAM',
            /quota/i.test(said)
              ? `ElevenLabs báo đã hết ký tự của gói tháng này${said ? ` (${said})` : ''}`
              : auth
                ? `ElevenLabs từ chối key (HTTP ${res.status}): kiểm tra API key${said ? ` (${said})` : ''}`
                : res.status === 404
                  ? `ElevenLabs không tìm thấy giọng ${voiceId}: kiểm tra mã giọng trong Secret Vault`
                  : res.status === 429
                    ? 'ElevenLabs báo quá nhiều yêu cầu cùng lúc. Chờ một chút rồi thử lại.'
                    : `ElevenLabs trả về HTTP ${res.status}${said ? `: ${said}` : ''}`,
          );
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) throw new VoiceError('UPSTREAM', 'Không nhận được âm thanh');
        return buf;
      } catch (e) {
        if (e instanceof VoiceError) throw e;
        if (ctrl.signal.aborted)
          throw new VoiceError(
            'TIMEOUT',
            `Quá ${VOICEOVER_LIMITS.timeoutSec} giây không có phản hồi`,
          );
        throw new VoiceError('UPSTREAM', 'Không kết nối được ElevenLabs');
      } finally {
        clearTimeout(timer);
      }
    }
  }

  /** One call to the provider's speech endpoint; the key is sent only to that provider. */
  private async speakOpenAi(
    provider: ProviderRow,
    apiKey: string | null,
    payload: Record<string, unknown>,
  ): Promise<Buffer> {
    const baseUrl = baseUrlFor(provider.kind, provider.baseUrl);
    await assertAllowedProviderUrl(baseUrl, {
      kind: provider.kind,
      allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), VOICEOVER_LIMITS.timeoutSec * 1000);
    try {
      const res = await fetch(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
        redirect: 'error',
      });
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const j = (await res.json()) as { error?: { message?: string } };
          if (j.error?.message) message = `${message}: ${j.error.message.slice(0, 200)}`;
        } catch {
          /* not JSON */
        }
        throw new VoiceError(
          res.status === 401 || res.status === 403 ? 'AUTH' : 'UPSTREAM',
          message,
        );
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) throw new VoiceError('UPSTREAM', 'Không nhận được âm thanh');
      return buf;
    } catch (e) {
      if (e instanceof VoiceError) throw e;
      if (ctrl.signal.aborted)
        throw new VoiceError(
          'TIMEOUT',
          `Quá ${VOICEOVER_LIMITS.timeoutSec} giây không có phản hồi`,
        );
      throw new VoiceError('UPSTREAM', 'Không kết nối được dịch vụ giọng đọc');
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The model a reading is recorded under. */
function speechModel(provider: ProviderRow | null, voice: Voice, elevenModel: string): string {
  if (provider) return VOICEOVER_LIMITS.model;
  if (VOICE_INFO[voice].eleven) return `elevenlabs-${elevenModel}`;
  return VOICE_INFO[voice].styles ? AZURE_SPEECH.maiModel : AZURE_SPEECH.model;
}

/** The price a reading is recorded at, in USD per million characters. */
function speechPrice(provider: ProviderRow | null, voice: Voice): number {
  if (provider) return VOICEOVER_LIMITS.usdPerMillionChars;
  return VOICE_INFO[voice].eleven ? ELEVENLABS.usdPerMillionChars : AZURE_SPEECH.usdPerMillionChars;
}

class VoiceError extends Error {
  constructor(
    readonly code: 'AUTH' | 'UPSTREAM' | 'TIMEOUT',
    message: string,
  ) {
    super(message);
  }
}

/** The reading style, plus the pace in words, for voices that follow instructions over speed. */
export function speedHint(style: string, speed: number, language: 'vi' | 'en'): string {
  if (speed >= 0.95 && speed <= 1.05) return style;
  const faster = speed > 1;
  const hint =
    language === 'vi'
      ? faster
        ? 'Nhịp đọc nhanh hơn bình thường.'
        : 'Nhịp đọc chậm rãi hơn bình thường.'
      : faster
        ? 'Speak at a faster pace than usual.'
        : 'Speak at a slower, relaxed pace.';
  return `${style} ${hint}`;
}
