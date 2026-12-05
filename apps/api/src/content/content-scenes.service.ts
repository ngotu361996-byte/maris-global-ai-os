import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  ASSEMBLE_LIMITS,
  parseStoryboard,
  STORYBOARD,
  STORYBOARD_RULES,
  storyboardPrompt,
  storyboardSchema,
  type StoryboardInput,
  type StoryboardResponse,
  type StoryboardScene,
  parseStoryboardScenes,
  parseStoryboardScript,
  STORYBOARD_SCENES_RULES,
  STORYBOARD_SCRIPT_RULES,
  storyboardScenesPrompt,
  storyboardScenesSchema,
  storyboardScriptPrompt,
  type StoryboardScenesInput,
  type StoryboardScenesResponse,
  type StoryboardScriptResponse,
  ASSEMBLY_SCRIPT,
  ASSEMBLY_SCRIPT_RULES,
  assemblyScriptPrompt,
  assemblyScriptSchema,
  parseAssemblyScript,
  scriptSlots,
  type AssemblyScriptInput,
  type AssemblyScriptResponse,
  ASSEMBLY_DRAFT_RULES,
  assemblyDraftPrompt,
  assemblyDraftSchema,
  parseAssemblyDraft,
  parseSceneNotes,
  SCENE_NOTE_LIMITS,
  SCENE_NOTE_RULES,
  sceneNotePrompt,
  scenesResultSchema,
  VIDEO_SCENES,
  type AssemblyDraft,
  type AssemblyDraftInput,
  type AssemblyDraftResponse,
  type VideoAnalysisResponse,
  sceneTextLevel,
  textAreasResultSchema,
  textSpans,
  textsFromTextAreas,
  STORYBOARD_HEARD_MAX,
  type TextLevel,
} from '@maris/contracts';
import type { ChatTurn } from '../ai/adapters';
import { AiProvidersService } from '../ai/ai-providers.service';
import { AiRouterService, type ProviderRow, type RouteResult } from '../ai/ai-router.service';
import { orderCandidates, type Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { WorkerJobsService } from '../devices/worker-jobs.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentMediaService } from './content-media.service';
import { ContentService } from './content.service';

const { aiProviderCalls, contentMediaOutputs, contentSceneNotes, contentSubtitles } = schema;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
/** How long the AI may take to look at the sheet and answer. */
const DESCRIBE_TIMEOUT_MS = 120_000;

/**
 * An AI that looks at pictures describes the scenes of a video (Sprint 59, the second part of the
 * vid.analyze skill). It is shown the sheet of scene pictures a worker made and answers with one
 * short text per scene and a summary. The call goes through the Emergency Stop, the Cost Governor
 * and the AI Router like any other AI call and is recorded with them; nothing is sent anywhere.
 */
@Injectable()
export class ContentScenesService {
  private readonly logger = new Logger('ContentScenes');

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly media: ContentMediaService,
    private readonly jobs: WorkerJobsService,
    private readonly providers: AiProvidersService,
    private readonly models: ModelsService,
    private readonly governor: CostGovernorService,
    private readonly router: AiRouterService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
  ) {}

  async describe(ctx: Ctx, assetId: string): Promise<VideoAnalysisResponse> {
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      if (asset.archivedAt)
        throw new ConflictException({
          code: 'CONTENT_STATE',
          message: 'Video gốc đã được lưu trữ',
        });
      if (asset.rightsStatus === 'restricted')
        throw bad(
          'MEDIA_RIGHTS_RESTRICTED',
          `Video gốc “${asset.title}” được đánh dấu Không được dùng`,
        );
      const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', assetId, 1);
      const result =
        found?.response.status === 'completed'
          ? scenesResultSchema.safeParse(found.response.result)
          : null;
      if (!found || !result?.success)
        throw bad('SCENES_NOT_READY', 'Chia cảnh video trước, rồi mới nhờ AI mô tả các cảnh');
      const [out] = await tx
        .select({ itemId: contentMediaOutputs.itemId })
        .from(contentMediaOutputs)
        .where(
          and(
            eq(contentMediaOutputs.jobId, found.response.id),
            eq(contentMediaOutputs.preset, VIDEO_SCENES),
          ),
        );
      if (!out) throw bad('SCENES_NOT_READY', 'Bảng ảnh các cảnh không còn; chia cảnh lại');
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const candidates = await this.governor.filter(
        tx,
        ctx.tenantId,
        applyRegistry(
          orderCandidates(rows, null, null),
          await this.models.rows(tx, ctx.tenantId),
          undefined,
        ),
      );
      if (!candidates.length)
        throw new ConflictException({
          code: 'NO_PROVIDER',
          message: 'Chưa có AI Provider nào đang bật',
        });
      return { jobId: found.response.id, sheetItemId: out.itemId, result: result.data, candidates };
    });

    const sheet = await this.sheetImage(ctx, prepared.sheetItemId);
    const messages: ChatTurn[] = [
      { role: 'system', content: SCENE_NOTE_RULES },
      {
        role: 'user',
        content: sceneNotePrompt(prepared.result.scenes, prepared.result.sheet),
        images: [sheet],
      },
    ];
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), DESCRIBE_TIMEOUT_MS);
    let routed: RouteResult;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }

    let notes: { scenes: string[]; summary: string } | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        notes = parseSceneNotes(routed.content, prepared.result.scenes.length);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      if (routed.calls.length) {
        await tx.insert(aiProviderCalls).values(
          routed.calls.map((c) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            contentItemId: prepared.sheetItemId,
            providerId: c.providerId,
            model: c.model,
            outcome: c.outcome,
            errorCode: c.errorCode,
            inputTokens: c.inputTokens,
            outputTokens: c.outputTokens,
            costUsd: c.costUsd == null ? null : String(c.costUsd),
            latencyMs: c.latencyMs,
          })),
        );
        await this.governor.afterSpend(tx, ctx.tenantId);
      }
      if (!notes) return;
      const row = {
        scenes: notes.scenes,
        summary: notes.summary,
        providerId: routed.provider?.id ?? null,
        model: routed.model ?? '',
        createdBy: ctx.userId,
        updatedAt: new Date(),
      };
      await tx
        .insert(contentSceneNotes)
        .values({ jobId: prepared.jobId, tenantId: ctx.tenantId, assetId, ...row })
        .onConflictDoUpdate({ target: contentSceneNotes.jobId, set: row });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.analysis.described',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          jobId: prepared.jobId,
          scenes: notes.scenes.length,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });

    if (!notes) {
      this.logger.warn(
        `scene notes for job ${prepared.jobId} failed: ${routed.errorCode ?? 'UNREADABLE'}`,
      );
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'SCENES_AI_UNREADABLE' : 'SCENES_AI_FAILED',
          message: `AI chưa mô tả được các cảnh: ${problem}`,
        },
        502,
      );
    }
    return (await this.media.analyses(ctx, assetId)).analysis!;
  }

  /**
   * An AI proposes an assembly from the described scenes of a video (Sprint 67, the Video Editor
   * agent of the Media AI design): which scenes, in what order, with which texts. It reads only
   * the descriptions kept by `describe`; the proposal fills the assembly form and nothing is
   * queued or saved, so a person still decides what is made.
   */
  async draft(ctx: Ctx, assetId: string, raw: AssemblyDraftInput): Promise<AssemblyDraftResponse> {
    const input = assemblyDraftSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      if (asset.archivedAt)
        throw new ConflictException({
          code: 'CONTENT_STATE',
          message: 'Video gốc đã được lưu trữ',
        });
      if (asset.rightsStatus === 'restricted')
        throw bad(
          'MEDIA_RIGHTS_RESTRICTED',
          `Video gốc “${asset.title}” được đánh dấu Không được dùng`,
        );
      const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', assetId, 1);
      const result =
        found?.response.status === 'completed'
          ? scenesResultSchema.safeParse(found.response.result)
          : null;
      if (!found || !result?.success)
        throw bad('SCENES_NOT_READY', 'Chia cảnh video trước, rồi mới nhờ AI đề xuất bản dựng');
      const [notes] = await tx
        .select({ scenes: contentSceneNotes.scenes, summary: contentSceneNotes.summary })
        .from(contentSceneNotes)
        .where(
          and(
            eq(contentSceneNotes.jobId, found.response.id),
            eq(contentSceneNotes.tenantId, ctx.tenantId),
          ),
        );
      if (!notes || notes.scenes.length !== result.data.scenes.length)
        throw bad(
          'SCENES_NOT_DESCRIBED',
          'Bấm “AI mô tả các cảnh” trước: AI cần mô tả của từng cảnh để đề xuất bản dựng',
        );
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const candidates = await this.governor.filter(
        tx,
        ctx.tenantId,
        applyRegistry(
          orderCandidates(rows, null, null),
          await this.models.rows(tx, ctx.tenantId),
          undefined,
        ),
      );
      if (!candidates.length)
        throw new ConflictException({
          code: 'NO_PROVIDER',
          message: 'Chưa có AI Provider nào đang bật',
        });
      // How cleanly each scene's old text can be taken out (Sprint 105), when the video was searched.
      const [search] = await this.jobs.findByInput(
        tx,
        ctx,
        'media.find_text',
        'assetId',
        assetId,
        1,
      );
      const text =
        search?.response.status === 'completed'
          ? textAreasResultSchema.safeParse(search.response.result)
          : null;
      const levels: TextLevel[] | null = text?.success
        ? result.data.scenes.map((sc) => sceneTextLevel(sc, textSpans(text.data)))
        : null;
      return { jobId: found.response.id, scenes: result.data.scenes, notes, candidates, levels };
    });

    const messages: ChatTurn[] = [
      { role: 'system', content: ASSEMBLY_DRAFT_RULES },
      {
        role: 'user',
        content: assemblyDraftPrompt(
          prepared.scenes,
          prepared.notes,
          input.goal,
          input.maxSec,
          prepared.levels,
        ),
      },
    ];
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), DESCRIBE_TIMEOUT_MS);
    let routed: RouteResult;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }

    let draft: AssemblyDraft | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        draft = parseAssemblyDraft(routed.content, prepared.scenes, input.maxSec);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      if (routed.calls.length) {
        await tx.insert(aiProviderCalls).values(
          routed.calls.map((c) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            providerId: c.providerId,
            model: c.model,
            outcome: c.outcome,
            errorCode: c.errorCode,
            inputTokens: c.inputTokens,
            outputTokens: c.outputTokens,
            costUsd: c.costUsd == null ? null : String(c.costUsd),
            latencyMs: c.latencyMs,
          })),
        );
        await this.governor.afterSpend(tx, ctx.tenantId);
      }
      if (!draft) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.assembly.drafted',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          jobId: prepared.jobId,
          goal: input.goal,
          maxSec: input.maxSec,
          scenes: draft.order.map((i) => i + 1),
          dropped: draft.dropped,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });

    if (!draft) {
      this.logger.warn(
        `assembly draft for job ${prepared.jobId} failed: ${routed.errorCode ?? 'UNREADABLE'}`,
      );
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'DRAFT_AI_UNREADABLE' : 'DRAFT_AI_FAILED',
          message: `AI chưa đề xuất được bản dựng: ${problem}`,
        },
        502,
      );
    }
    const last = prepared.scenes.length - 1;
    const text = (t: string, when: 'start' | 'end') =>
      t ? [{ text: t, when, position: 'bottom' as const, seconds: 3 }] : [];
    return {
      title: draft.title || null,
      clips: draft.order.map((i) => ({
        assetId,
        startSec: prepared.scenes[i]!.start,
        // The last scene runs to the end of the video, whatever its length was measured as.
        endSec: i === last ? null : prepared.scenes[i]!.end,
        scene: i + 1,
      })),
      texts: [...text(draft.startText, 'start'), ...text(draft.endText, 'end')],
      why: draft.why,
      totalSec: draft.totalSec,
      dropped: draft.dropped,
      model: routed.model ?? '',
    };
  }

  /**
   * AI writes the voice of an assembly made from several videos (Sprint 109): one line for each
   * part, from the descriptions of the scenes the part shows, as long as the part lasts in the
   * assembled video. The lines fill the form; a person reads them over before they are voiced.
   */
  async script(ctx: Ctx, raw: AssemblyScriptInput): Promise<AssemblyScriptResponse> {
    const input = assemblyScriptSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const seen = new Map<
        string,
        {
          title: string;
          durationSec: number | null;
          scenes: { start: number; end: number }[];
          notes: string[];
        }
      >();
      for (const id of new Set(input.parts.map((p) => p.assetId))) {
        const asset = await this.content.assetIn(tx, ctx, id);
        if (asset.archivedAt || asset.rightsStatus === 'restricted')
          throw bad(
            'MEDIA_RIGHTS_RESTRICTED',
            `Video “${asset.title}” không được dùng hoặc đã lưu trữ`,
          );
        const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', id, 1);
        const result =
          found?.response.status === 'completed'
            ? scenesResultSchema.safeParse(found.response.result)
            : null;
        let notes: string[] = [];
        if (found && result?.success) {
          const [row] = await tx
            .select({ scenes: contentSceneNotes.scenes })
            .from(contentSceneNotes)
            .where(
              and(
                eq(contentSceneNotes.jobId, found.response.id),
                eq(contentSceneNotes.tenantId, ctx.tenantId),
              ),
            );
          if (row && row.scenes.length === result.data.scenes.length) notes = row.scenes;
        }
        seen.set(id, {
          title: asset.title,
          durationSec: result?.success ? result.data.durationSec : null,
          scenes: result?.success ? result.data.scenes : [],
          notes,
        });
      }
      const lengths = input.parts.map((p, i) => {
        const v = seen.get(p.assetId)!;
        const end = p.endSec ?? v.durationSec;
        if (end === null)
          throw bad(
            'SCRIPT_PART_LENGTH',
            `Đoạn ${i + 1}: ghi ô “Đến”, hoặc chia cảnh video “${v.title}” để biết video dài bao lâu`,
          );
        if (end <= p.startSec)
          throw bad('SCRIPT_PART_LENGTH', `Đoạn ${i + 1}: “Đến” phải sau “Từ”`);
        return end - p.startSec;
      });
      const parts = input.parts.map((p, i) => {
        const v = seen.get(p.assetId)!;
        const end = p.startSec + lengths[i]!;
        const notes = v.scenes
          .flatMap((sc, k) =>
            Math.min(end, sc.end) - Math.max(p.startSec, sc.start) > 0.3 && v.notes[k]
              ? [v.notes[k]!]
              : [],
          )
          .slice(0, ASSEMBLY_SCRIPT.notesPerPart);
        return { title: v.title, notes };
      });
      if (parts.every((p) => p.notes.length === 0) && !input.goal)
        throw bad(
          'SCENES_NOT_DESCRIBED',
          'Bấm “AI mô tả các cảnh” cho các video, hoặc ghi mục tiêu của video, để AI biết viết lời gì',
        );
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const candidates = await this.governor.filter(
        tx,
        ctx.tenantId,
        applyRegistry(
          orderCandidates(rows, null, null),
          await this.models.rows(tx, ctx.tenantId),
          undefined,
        ),
      );
      if (!candidates.length)
        throw new ConflictException({
          code: 'NO_PROVIDER',
          message: 'Chưa có AI Provider nào đang bật',
        });
      const slots = scriptSlots(
        lengths,
        input.introSec,
        input.fade ? ASSEMBLE_LIMITS.transitionSec : 0,
        input.language,
      );
      if (slots.every((s) => s.maxChars === 0))
        throw bad('SCRIPT_PART_LENGTH', 'Các đoạn quá ngắn để đọc lời');
      return { parts, slots, candidates };
    });

    const messages: ChatTurn[] = [
      { role: 'system', content: ASSEMBLY_SCRIPT_RULES },
      {
        role: 'user',
        content: assemblyScriptPrompt(prepared.slots, prepared.parts, input.goal, input.language),
      },
    ];
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), DESCRIBE_TIMEOUT_MS);
    let routed: RouteResult;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }
    let lines: string[] | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        lines = parseAssemblyScript(routed.content, prepared.slots);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      if (routed.calls.length) {
        await tx.insert(aiProviderCalls).values(
          routed.calls.map((c) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            providerId: c.providerId,
            model: c.model,
            outcome: c.outcome,
            errorCode: c.errorCode,
            inputTokens: c.inputTokens,
            outputTokens: c.outputTokens,
            costUsd: c.costUsd == null ? null : String(c.costUsd),
            latencyMs: c.latencyMs,
          })),
        );
        await this.governor.afterSpend(tx, ctx.tenantId);
      }
      if (!lines) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.assembly.scripted',
        targetType: 'content_asset',
        targetId: input.parts[0]!.assetId,
        metadata: {
          assetIds: [...new Set(input.parts.map((p) => p.assetId))],
          parts: input.parts.length,
          language: input.language,
          goal: input.goal,
          chars: lines.reduce((n, l) => n + l.length, 0),
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!lines)
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'SCRIPT_AI_UNREADABLE' : 'SCRIPT_AI_FAILED',
          message: `AI chưa viết được lời đọc: ${problem}`,
        },
        502,
      );
    return {
      lines: prepared.slots.map((s, i) => ({ ...s, text: lines![i]! })),
      language: input.language,
      model: routed.model ?? '',
    };
  }

  /**
   * AI dựng video (Sprint 110), script first: from the described scenes of several videos (e.g. a
   * folder), AI writes the lines to read and picks for each line the scenes that show what it says.
   * Nothing is saved but the audit: the lines fill a table the person checks before they are read.
   */
  async storyboard(ctx: Ctx, raw: StoryboardInput): Promise<StoryboardResponse> {
    const input = storyboardSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const { videos, scenes: kept, skipped } = await this.scenePool(tx, ctx, input.assetIds);
      const candidates = await this.candidates(tx, ctx);
      return { videos, scenes: kept, skipped, candidates };
    });

    const messages: ChatTurn[] = [
      { role: 'system', content: STORYBOARD_RULES },
      {
        role: 'user',
        content: storyboardPrompt(
          prepared.videos,
          prepared.scenes,
          input.goal,
          input.targetSec,
          input.language,
        ),
      },
    ];
    const routed = await this.ask(ctx, prepared.candidates, messages);
    let lines: StoryboardResponse['lines'] | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        lines = parseStoryboard(routed.content, prepared.scenes.length);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      await this.spend(tx, ctx, routed);
      if (!lines) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.storyboard.drafted',
        targetType: 'content_asset',
        targetId: input.assetIds[0]!,
        metadata: {
          assetIds: [...new Set(input.assetIds)],
          skipped: prepared.skipped.map((v) => v.assetId),
          scenes: prepared.scenes.length,
          lines: lines.length,
          targetSec: input.targetSec,
          language: input.language,
          goal: input.goal,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!lines)
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'STORYBOARD_AI_UNREADABLE' : 'STORYBOARD_AI_FAILED',
          message: `AI chưa viết được kịch bản: ${problem}`,
        },
        502,
      );
    return {
      lines,
      scenes: prepared.scenes.map((sc) => ({
        ref: sc.ref,
        assetId: sc.assetId,
        scene: sc.scene,
        start: sc.start,
        end: sc.end,
        note: sc.note,
        level: sc.level,
      })),
      skipped: prepared.skipped,
      language: input.language,
      model: routed.model ?? '',
    };
  }

  /**
   * AI dựng video, step 1 of the owner's order (Sprint 112): the script, written before any scene
   * is picked, from the goal and what the videos are about (their names, and the summary of those
   * already described). Nothing is saved but the audit; the person reads it over.
   */
  async storyboardScript(ctx: Ctx, raw: StoryboardInput): Promise<StoryboardScriptResponse> {
    const input = storyboardSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const videos: {
        title: string;
        summary: string | null;
        heard: { language: string | null; text: string } | null;
        read: string[];
      }[] = [];
      const looked: StoryboardScriptResponse['looked'] = [];
      const skipped: StoryboardScriptResponse['skipped'] = [];
      for (const id of new Set(input.assetIds)) {
        const asset = await this.content.assetIn(tx, ctx, id);
        if (asset.archivedAt || asset.rightsStatus === 'restricted') {
          skipped.push({
            assetId: id,
            title: asset.title,
            reason: 'không được dùng hoặc đã lưu trữ',
          });
          continue;
        }
        const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', id, 1);
        let summary: string | null = null;
        if (found?.response.status === 'completed') {
          const [row] = await tx
            .select({ summary: contentSceneNotes.summary })
            .from(contentSceneNotes)
            .where(
              and(
                eq(contentSceneNotes.jobId, found.response.id),
                eq(contentSceneNotes.tenantId, ctx.tenantId),
              ),
            );
          summary = row?.summary || null;
        }
        // What is said in the video (Sprint 115): its latest speech turned into text.
        const [speech] = await tx
          .select({ language: contentSubtitles.language, cues: contentSubtitles.cues })
          .from(contentSubtitles)
          .where(
            and(
              eq(contentSubtitles.tenantId, ctx.tenantId),
              eq(contentSubtitles.assetId, id),
              eq(contentSubtitles.source, 'speech'),
              eq(contentSubtitles.status, 'ready'),
            ),
          )
          .orderBy(desc(contentSubtitles.createdAt))
          .limit(1);
        const said = (speech?.cues ?? [])
          .map((c) => c.text.replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .join(' ')
          .slice(0, STORYBOARD_HEARD_MAX);
        const heard = said ? { language: speech!.language, text: said } : null;
        // And what is printed on it: the text its latest search read surely, each once.
        const [search] = await this.jobs.findByInput(tx, ctx, 'media.find_text', 'assetId', id, 1);
        const result =
          search?.response.status === 'completed'
            ? textAreasResultSchema.safeParse(search.response.result)
            : null;
        const read = result?.success
          ? [
              ...new Set(
                textsFromTextAreas(result.data)
                  .map((t) => t.trim())
                  .filter(Boolean),
              ),
            ]
          : [];
        videos.push({ title: asset.title, summary, heard, read });
        looked.push({
          assetId: id,
          described: !!summary,
          heard: !!heard,
          read: read.length > 0,
        });
      }
      if (videos.length === 0)
        throw bad('STORYBOARD_NO_VIDEO', 'Không có video nào dùng được trong các video đã chọn');
      return { videos, skipped, looked, candidates: await this.candidates(tx, ctx) };
    });
    const routed = await this.ask(ctx, prepared.candidates, [
      { role: 'system', content: STORYBOARD_SCRIPT_RULES },
      {
        role: 'user',
        content: storyboardScriptPrompt(
          prepared.videos,
          input.goal,
          input.targetSec,
          input.language,
        ),
      },
    ]);
    let lines: string[] | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        lines = parseStoryboardScript(routed.content);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';
    await this.db.withContext(ctx, async (tx) => {
      await this.spend(tx, ctx, routed);
      if (!lines) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.storyboard.scripted',
        targetType: 'content_asset',
        targetId: input.assetIds[0]!,
        metadata: {
          assetIds: [...new Set(input.assetIds)],
          lines: lines.length,
          targetSec: input.targetSec,
          language: input.language,
          goal: input.goal,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!lines)
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'STORYBOARD_AI_UNREADABLE' : 'STORYBOARD_AI_FAILED',
          message: `AI chưa viết được kịch bản: ${problem}`,
        },
        502,
      );
    return {
      lines,
      skipped: prepared.skipped,
      looked: prepared.looked,
      language: input.language,
      model: routed.model ?? '',
    };
  }

  /**
   * AI dựng video, the last step before the music (Sprint 112): with the script read and the
   * videos split, described and searched for old text, AI picks for each line the scenes that show
   * what it says and last as long as it was read, the scenes with no old text first.
   */
  async storyboardScenes(ctx: Ctx, raw: StoryboardScenesInput): Promise<StoryboardScenesResponse> {
    const input = storyboardScenesSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const pool = await this.scenePool(tx, ctx, input.assetIds);
      return { ...pool, candidates: await this.candidates(tx, ctx) };
    });
    const routed = await this.ask(ctx, prepared.candidates, [
      { role: 'system', content: STORYBOARD_SCENES_RULES },
      {
        role: 'user',
        content: storyboardScenesPrompt(prepared.videos, prepared.scenes, input.lines),
      },
    ]);
    let picks: number[][] | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        picks = parseStoryboardScenes(routed.content, input.lines.length, prepared.scenes.length);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';
    await this.db.withContext(ctx, async (tx) => {
      await this.spend(tx, ctx, routed);
      if (!picks) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.storyboard.scenes_picked',
        targetType: 'content_asset',
        targetId: input.assetIds[0]!,
        metadata: {
          assetIds: [...new Set(input.assetIds)],
          skipped: prepared.skipped.map((v) => v.assetId),
          scenes: prepared.scenes.length,
          lines: input.lines.length,
          picked: picks.reduce((n, p) => n + p.length, 0),
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!picks)
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'STORYBOARD_AI_UNREADABLE' : 'STORYBOARD_AI_FAILED',
          message: `AI chưa chọn được cảnh: ${problem}`,
        },
        502,
      );
    return {
      lines: input.lines.map((l, i) => ({ text: l.text, scenes: picks![i]! })),
      scenes: prepared.scenes.map((sc) => ({
        ref: sc.ref,
        assetId: sc.assetId,
        scene: sc.scene,
        start: sc.start,
        end: sc.end,
        note: sc.note,
        level: sc.level,
      })),
      skipped: prepared.skipped,
      durations: prepared.durations,
      model: routed.model ?? '',
    };
  }

  /**
   * The scenes of `assetIds` an AI may pick from (Sprint 110; shared since Sprint 112): only videos
   * split and described, the scenes too short to show left out, the cleanest first when there are
   * too many. How long each video is goes with them.
   */
  private async scenePool(tx: Tx, ctx: Ctx, assetIds: readonly string[]) {
    const durations: Record<string, number | null> = {};
    const videos: { title: string }[] = [];
    const scenes: (StoryboardScene & { video: number })[] = [];
    const skipped: StoryboardResponse['skipped'] = [];
    for (const id of new Set(assetIds)) {
      const asset = await this.content.assetIn(tx, ctx, id);
      const skip = (reason: string) => skipped.push({ assetId: id, title: asset.title, reason });
      if (asset.archivedAt || asset.rightsStatus === 'restricted') {
        skip('không được dùng hoặc đã lưu trữ');
        continue;
      }
      const [found] = await this.jobs.findByInput(tx, ctx, 'media.analyze', 'assetId', id, 1);
      const result =
        found?.response.status === 'completed'
          ? scenesResultSchema.safeParse(found.response.result)
          : null;
      if (!found || !result?.success) {
        skip('chưa chia cảnh xong');
        continue;
      }
      const [row] = await tx
        .select({ scenes: contentSceneNotes.scenes })
        .from(contentSceneNotes)
        .where(
          and(
            eq(contentSceneNotes.jobId, found.response.id),
            eq(contentSceneNotes.tenantId, ctx.tenantId),
          ),
        );
      if (!row || row.scenes.length !== result.data.scenes.length) {
        skip('các cảnh chưa được AI mô tả');
        continue;
      }
      const [search] = await this.jobs.findByInput(tx, ctx, 'media.find_text', 'assetId', id, 1);
      const text =
        search?.response.status === 'completed'
          ? textAreasResultSchema.safeParse(search.response.result)
          : null;
      const spans = text?.success ? textSpans(text.data) : null;
      durations[id] = result.data.durationSec;
      const video = videos.length;
      videos.push({ title: asset.title });
      result.data.scenes.forEach((sc, k) => {
        if (sc.end - sc.start < STORYBOARD.sceneMinSec || !row.scenes[k]) return;
        scenes.push({
          ref: 0,
          video,
          assetId: id,
          scene: k,
          start: sc.start,
          end: sc.end,
          note: row.scenes[k]!,
          level: spans ? sceneTextLevel(sc, spans) : null,
        });
      });
    }
    if (scenes.length === 0)
      throw bad(
        'SCENES_NOT_DESCRIBED',
        'Chưa có video nào được chia cảnh và AI mô tả cảnh. Bấm “Chuẩn bị video” rồi chờ xong.',
      );
    // Too many scenes: the cleanest first, then in the order of the videos.
    const rank = (sc: { level: TextLevel | null }) =>
      sc.level === 'hard' ? 2 : sc.level === 'easy' ? 1 : 0;
    const kept = scenes
      .map((sc, i) => ({ sc, i }))
      .sort((a, b) => rank(a.sc) - rank(b.sc) || a.i - b.i)
      .slice(0, STORYBOARD.scenesMax)
      .sort((a, b) => a.i - b.i)
      .map(({ sc }, ref) => ({ ...sc, ref }));
    return { videos, scenes: kept, skipped, durations };
  }

  /** The AI providers a call may go to, in order; none enabled is refused. */
  private async candidates(tx: Tx, ctx: Ctx) {
    const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
    const candidates = await this.governor.filter(
      tx,
      ctx.tenantId,
      applyRegistry(
        orderCandidates(rows, null, null),
        await this.models.rows(tx, ctx.tenantId),
        undefined,
      ),
    );
    if (!candidates.length)
      throw new ConflictException({
        code: 'NO_PROVIDER',
        message: 'Chưa có AI Provider nào đang bật',
      });
    return candidates;
  }

  /** One AI call, stopped by the Emergency Stop or after the time allowed. */
  private async ask(
    ctx: Ctx,
    candidates: Parameters<AiRouterService['route']>[0]['candidates'],
    messages: ChatTurn[],
  ): Promise<RouteResult> {
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), DESCRIBE_TIMEOUT_MS);
    try {
      return await this.router.route({
        candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }
  }

  /** What the calls of `routed` cost, recorded for the Cost Governor. */
  private async spend(tx: Tx, ctx: Ctx, routed: RouteResult): Promise<void> {
    if (!routed.calls.length) return;
    await tx.insert(aiProviderCalls).values(
      routed.calls.map((c) => ({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        providerId: c.providerId,
        model: c.model,
        outcome: c.outcome,
        errorCode: c.errorCode,
        inputTokens: c.inputTokens,
        outputTokens: c.outputTokens,
        costUsd: c.costUsd == null ? null : String(c.costUsd),
        latencyMs: c.latencyMs,
      })),
    );
    await this.governor.afterSpend(tx, ctx.tenantId);
  }

  /** The sheet of scene pictures as the AI gets it; a sheet too large to send is refused. */
  private async sheetImage(ctx: Ctx, itemId: string): Promise<{ mime: string; data: string }> {
    const file = await this.content.versionFile(ctx, itemId, 1);
    if (file.size > SCENE_NOTE_LIMITS.sheetMaxBytes) {
      file.stream.destroy();
      throw bad('SCENES_SHEET_TOO_LARGE', 'Bảng ảnh các cảnh quá lớn để gửi cho AI; chia cảnh lại');
    }
    const chunks: Buffer[] = [];
    for await (const c of file.stream) chunks.push(c as Buffer);
    return { mime: file.mime, data: Buffer.concat(chunks).toString('base64') };
  }
}
