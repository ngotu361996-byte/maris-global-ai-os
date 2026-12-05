import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import {
  IMAGE_PRESET_INFO,
  JOB_POLL_SEC,
  MEDIA_LIMITS,
  FIND_TEXT,
  ASSEMBLE_LIMITS,
  SCENE_LIMITS,
  SILENCE_CUT,
  scenesFromCuts,
  scenesResultSchema,
  shiftCues,
  SUBTITLE_LIMITS,
  textAreasResultSchema,
  textAreaSeconds,
  textPieceSeconds,
  textFrameCount,
  toSrt,
  transcriptResultSchema,
  VIDEO_COVER,
  VIDEO_ASSEMBLED,
  VIDEO_SCENES,
  workerJobInputSchemas,
  type Cue,
  type TranscriptResult,
  type ImagePreset,
  type MediaOutput,
  type AgentJob,
  type WorkerFeature,
  type WorkerJobKind,
} from '@maris/contracts';
import {
  claimJob,
  downloadJobFile,
  downloadJobFileTo,
  finishJob,
  jobProgress,
  ServerError,
  uploadDemoPreview,
  uploadJobOutput,
  uploadJobOutputFile,
  uploadEditResult,
  fetchJobSubtitle,
  sendTranscript,
} from './client';
import { runEditPlan } from './edit';
import { mediaAiProblem, mediaAiReady, runMediaAi } from './media-ai';
import { loadSharp, renderImage } from './image';
import { AGENT_VERSION, parseNvidiaSmi } from './metrics';
import { DevTestCancelled, runDevTest } from './devtest';
import { dockerAvailable, runSandbox } from './sandbox';
import {
  captureFfmpeg,
  coverArgs,
  cutRange,
  findFfmpeg,
  canStabilize,
  assembleArgs,
  assembleCues,
  assembleSpots,
  assembleParts,
  assembledLength,
  withStills,
  probeSound,
  probeVideo,
  runFfmpeg,
  speechArgs,
  ASSEMBLE_TEXT_FILE,
  assembleTexts,
  SUBTITLE_COVER_FILE,
  cuesThroughParts,
  detectSilence,
  parseSceneCuts,
  parseSilence,
  partsLength,
  partsToKeep,
  SCENE_MARK,
  sceneArgs,
  scenePictureArgs,
  sceneSheet,
  sceneSheetArgs,
  silenceArgs,
  stabilizeDetectArgs,
  REFRAME,
  reframeFps,
  reframeFrameArgs,
  reframePath,
  reframeShown,
  reframeThroughParts,
  scanReframe,
  type ReframeScan,
  voiceSilences,
  type Part,
  type Probe,
  SUBTITLE_FILE,
  coverSpot,
  outputSize,
  textFrameArgs,
  subtitlesOnCover,
  surroundBusy,
  surroundColor,
  textFrameSize,
  videoArgs,
} from './video';

/** Ollama on this machine only; the address is fixed so a job cannot point the worker elsewhere. */
export const OLLAMA_URL = 'http://127.0.0.1:11434';
/** How often a running job reports progress (and renews its lease). */
const REPORT_SEC = 10;
/** Most jobs this program runs at once, whatever the server allows. */
const LOCAL_MAX = 4;
const RESPONSE_MAX_CHARS = 48_000;

export interface JobContext {
  signal: AbortSignal;
  /** Records progress and a log line; sent with the next report. */
  report(progress?: number, note?: string, logLine?: string): void;
  server: string;
  /** The job's time limit; the job is stopped when it runs out. */
  timeoutSec: number;
  /** Fetches a library file of this job (only its own image and logo are allowed). */
  download(assetId: string, maxBytes: number): Promise<Buffer>;
  /** Sends one output image of this job. */
  upload(preset: ImagePreset, fileName: string, data: Buffer): Promise<{ itemId: string }>;
  /** Sends the preview or the full result of an edit plan's job. */
  uploadEdit(
    stage: 'preview' | 'final',
    fileName: string,
    data: Buffer,
  ): Promise<{ itemId: string | null }>;
  /** Saves a library file, or the voice-over item, of this job to disk. */
  downloadTo(
    what: { assetId: string } | { itemId: string } | { workspace: true },
    dest: string,
    maxBytes: number,
  ): Promise<number>;
  /** Sends one output file of this job from disk. */
  uploadFile(
    preset: ImagePreset | typeof VIDEO_COVER | typeof VIDEO_SCENES | typeof VIDEO_ASSEMBLED,
    fileName: string,
    file: string,
  ): Promise<{ itemId: string }>;
  /** Sends one DEMO screenshot of this dev.test job. */
  uploadPreview(index: number, data: Buffer): Promise<void>;
  /** Sends the timed text of this transcription job. */
  sendTranscript(result: TranscriptResult): Promise<{ cues: number }>;
  /** The subtitle this video job prints on its picture; for an assembly, the one named of a part. */
  subtitle(subtitleId?: string): Promise<Cue[]>;
}

export class JobError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** Sent with the failure, e.g. the output of a program that ran out of time. */
    readonly result?: unknown,
  ) {
    super(message);
  }
}

type Handler = (input: Record<string, unknown>, ctx: JobContext) => Promise<unknown>;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new JobError('CANCELLED', 'Đã dừng'));
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new JobError('CANCELLED', 'Đã dừng'));
      },
      { once: true },
    );
  });

function nvidiaDetails(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'nvidia-smi',
      ['--query-gpu=driver_version,name,memory.total', '--format=csv,noheader'],
      { timeout: 5000, windowsHide: true },
      (err, out) => resolve(err ? null : String(out).trim()),
    );
  });
}

export const HANDLERS: Record<WorkerJobKind, Handler> = {
  async diagnostics(_input, ctx) {
    ctx.report(10, 'Đọc thông tin máy');
    const disk = await statfs(
      process.platform === 'win32' ? `${process.env.SystemDrive ?? 'C:'}\\` : '/',
    )
      .then((s) => ({
        totalGb: Math.round(((s.blocks * s.bsize) / 1024 ** 3) * 10) / 10,
        freeGb: Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10,
      }))
      .catch(() => null);
    ctx.report(40, 'Đọc GPU');
    const gpuCsv = await new Promise<string>((resolve) =>
      execFile(
        'nvidia-smi',
        [
          '--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu',
          '--format=csv,noheader,nounits',
        ],
        { timeout: 5000, windowsHide: true },
        (err, out) => resolve(err ? '' : String(out)),
      ),
    );
    ctx.report(70, 'Đo độ trễ tới MARIS');
    const t0 = Date.now();
    let latencyMs: number | null = null;
    try {
      const r = await fetch(`${ctx.server}/health`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) latencyMs = Date.now() - t0;
    } catch {
      /* unreachable */
    }
    return {
      hostname: os.hostname(),
      os: `${os.type()} ${os.release()} (${os.arch()})`,
      uptimeHours: Math.round(os.uptime() / 360) / 10,
      cpu: {
        model: os.cpus()[0]?.model.trim() ?? null,
        cores: os.cpus().length,
        loadAvg: os.loadavg(),
      },
      ram: {
        totalMb: Math.round(os.totalmem() / 1024 ** 2),
        freeMb: Math.round(os.freemem() / 1024 ** 2),
      },
      disk,
      gpus: parseNvidiaSmi(gpuCsv),
      nvidia: await nvidiaDetails(),
      ollama: await ollamaModels(),
      node: process.version,
      agentVersion: AGENT_VERSION,
      latencyMs,
    };
  },

  async 'test.wait'(raw, ctx) {
    const input = workerJobInputSchemas['test.wait'].parse(raw);
    for (let i = 1; i <= input.seconds; i++) {
      await sleep(1000, ctx.signal);
      ctx.report(
        Math.round((i / input.seconds) * 100),
        `${i}/${input.seconds} giây`,
        i % 10 === 0 ? `Đã đếm ${i} giây` : undefined,
      );
    }
    if (input.fail) throw new JobError('TEST_FAILURE', 'Việc thử được yêu cầu báo lỗi');
    return { waitedSec: input.seconds };
  },

  async 'ollama.generate'(raw, ctx) {
    const input = workerJobInputSchemas['ollama.generate'].parse(raw);
    ctx.report(5, `Gọi model ${input.model}`);
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(`${OLLAMA_URL}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: input.model,
          prompt: input.prompt,
          stream: false,
          options: { num_predict: input.maxTokens },
        }),
        signal: ctx.signal,
      });
    } catch (e) {
      if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
      throw new JobError(
        'OLLAMA_UNREACHABLE',
        `Không gọi được Ollama trên máy này: ${(e as Error).message}`,
      );
    }
    const body = (await res.json().catch(() => ({}))) as {
      response?: string;
      error?: string;
      eval_count?: number;
      prompt_eval_count?: number;
    };
    if (!res.ok)
      throw new JobError('OLLAMA_ERROR', body.error ?? `Ollama trả về HTTP ${res.status}`);
    const text = body.response ?? '';
    return {
      model: input.model,
      response: text.length > RESPONSE_MAX_CHARS ? `${text.slice(0, RESPONSE_MAX_CHARS)}…` : text,
      promptTokens: body.prompt_eval_count ?? null,
      outputTokens: body.eval_count ?? null,
      durationMs: Date.now() - t0,
    };
  },

  async 'code.run'(raw, ctx) {
    const input = workerJobInputSchemas['code.run'].parse(raw);
    ctx.report(5, 'Khởi động sandbox');
    // Leave a few seconds before the job's limit to stop the container and send the output.
    const timeoutMs = Math.max(5, ctx.timeoutSec - 5) * 1000;
    const out = await runSandbox(input, { signal: ctx.signal, timeoutMs });
    if (out.cancelled) throw new JobError('CANCELLED', 'Đã dừng');
    const { cancelled: _cancelled, ...result } = out;
    if (out.timedOut)
      throw new JobError(
        'CODE_TIMEOUT',
        `Chương trình chạy quá ${Math.round(timeoutMs / 1000)} giây nên đã bị dừng`,
        result,
      );
    // 125 is Docker's own failure (e.g. the image could not be pulled), not the program's.
    if (out.exitCode === 125)
      throw new JobError(
        'SANDBOX_ERROR',
        `Docker không chạy được sandbox: ${out.stderr.trim().slice(0, 500)}`,
      );
    ctx.report(100, `Mã thoát ${out.exitCode}`);
    return result;
  },

  async 'dev.test'(raw, ctx) {
    const input = workerJobInputSchemas['dev.test'].parse(raw);
    try {
      return await runDevTest(input, {
        signal: ctx.signal,
        report: ctx.report,
        downloadWorkspace: (dest, maxBytes) => ctx.downloadTo({ workspace: true }, dest, maxBytes),
        uploadPreview: (index, data) => ctx.uploadPreview(index, data),
      });
    } catch (e) {
      if (e instanceof DevTestCancelled || ctx.signal.aborted)
        throw new JobError('CANCELLED', 'Đã dừng');
      throw e;
    }
  },

  async 'media.image'(raw, ctx) {
    const input = workerJobInputSchemas['media.image'].parse(raw);
    const sharp = await loadSharp();
    if (!sharp)
      throw new JobError('MEDIA_UNAVAILABLE', 'Máy này chưa có thư viện xử lý ảnh (sharp)');
    const maxBytes = MEDIA_LIMITS.imageMaxMb * 1024 * 1024;
    const fetchFile = async (id: string, what: string) => {
      try {
        return await ctx.download(id, maxBytes);
      } catch (e) {
        if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
        throw new JobError(
          'MEDIA_DOWNLOAD_FAILED',
          `Không tải được ${what}: ${(e as Error).message}`,
        );
      }
    };
    ctx.report(5, 'Tải ảnh gốc');
    const source = await fetchFile(input.assetId, 'ảnh gốc');
    const logo = input.logoAssetId ? await fetchFile(input.logoAssetId, 'logo') : null;
    const outputs: MediaOutput[] = [];
    for (const [i, preset] of input.presets.entries()) {
      if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
      const label = IMAGE_PRESET_INFO[preset].label;
      ctx.report(10 + Math.round((i / input.presets.length) * 85), `Đang làm ảnh ${label}`);
      let img;
      try {
        img = await renderImage(sharp, source, logo, preset, input);
      } catch (e) {
        throw new JobError('MEDIA_IMAGE_INVALID', `Không xử lý được ảnh: ${(e as Error).message}`);
      }
      let saved: { itemId: string };
      try {
        saved = await ctx.upload(
          preset,
          `${preset}-${img.width}x${img.height}.${img.ext}`,
          img.data,
        );
      } catch (e) {
        if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
        throw new JobError(
          'MEDIA_UPLOAD_FAILED',
          `Không gửi được ảnh ${label}: ${(e as Error).message}`,
        );
      }
      outputs.push({
        preset,
        itemId: saved.itemId,
        width: img.width,
        height: img.height,
        sizeBytes: img.data.length,
      });
      ctx.report(
        10 + Math.round(((i + 1) / input.presets.length) * 85),
        `Xong ${i + 1}/${input.presets.length}`,
        `Đã gửi ảnh ${label} ${img.width}×${img.height} (${Math.round(img.data.length / 1024)} KB)`,
      );
    }
    return { outputs };
  },

  async 'media.ai.image'(raw, ctx) {
    const input = workerJobInputSchemas['media.ai.image'].parse(raw);
    const sharp = await loadSharp();
    if (!sharp)
      throw new JobError('MEDIA_UNAVAILABLE', 'Máy này chưa có thư viện xử lý ảnh (sharp)');
    if (!(await mediaAiReady()))
      throw new JobError(
        'MEDIA_AI_UNAVAILABLE',
        (await mediaAiProblem()) ?? 'Media AI chưa sẵn sàng',
      );
    ctx.report(3, 'Tải ảnh gốc');
    let source: Buffer;
    try {
      source = await ctx.download(input.assetId, MEDIA_LIMITS.imageMaxMb * 1024 * 1024);
    } catch (e) {
      if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
      throw new JobError(
        'MEDIA_DOWNLOAD_FAILED',
        `Không tải được ảnh gốc: ${(e as Error).message}`,
      );
    }
    const started = Date.now();
    const budget = () => Math.max(10_000, ctx.timeoutSec * 1000 - (Date.now() - started) - 30_000);
    let img;
    try {
      img = await runEditPlan(
        sharp,
        source,
        input,
        (op, png) => {
          if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
          return runMediaAi(op, png, ctx.signal, budget());
        },
        (i, label, note) =>
          ctx.report(
            5 + Math.round(((i + 1) / input.steps.length) * 85),
            `Xong bước ${i + 1}/${input.steps.length}: ${label}`,
            `${label}: ${note}`,
          ),
        async (assetId) => {
          try {
            return await ctx.download(assetId, MEDIA_LIMITS.imageMaxMb * 1024 * 1024);
          } catch (e) {
            if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
            throw new JobError(
              'MEDIA_DOWNLOAD_FAILED',
              `Không tải được ảnh nền: ${(e as Error).message}`,
            );
          }
        },
      );
    } catch (e) {
      if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
      if (e instanceof JobError) throw e;
      throw new JobError('MEDIA_EDIT_FAILED', `Không sửa được ảnh: ${(e as Error).message}`);
    }
    const stage = input.preview ? 'preview' : 'final';
    let saved: { itemId: string | null };
    try {
      saved = await ctx.uploadEdit(
        stage,
        `${stage}-${img.width}x${img.height}.${img.ext}`,
        img.data,
      );
    } catch (e) {
      if (ctx.signal.aborted) throw new JobError('CANCELLED', 'Đã dừng');
      throw new JobError('MEDIA_UPLOAD_FAILED', `Không gửi được ảnh: ${(e as Error).message}`);
    }
    ctx.report(
      100,
      input.preview ? 'Đã gửi bản xem trước' : 'Đã gửi ảnh đã sửa',
      `Đã gửi ${img.width}×${img.height} (${Math.round(img.data.length / 1024)} KB)`,
    );
    return {
      planId: input.planId,
      preview: input.preview,
      itemId: saved.itemId,
      width: img.width,
      height: img.height,
      sizeBytes: img.data.length,
    };
  },

  async 'media.video'(raw, ctx) {
    const input = workerJobInputSchemas['media.video'].parse(raw);
    const ff = await findFfmpeg();
    if (!ff)
      throw new JobError(
        'MEDIA_UNAVAILABLE',
        'Máy này chưa cài FFmpeg (cài bằng: winget install --id Gyan.FFmpeg -e, rồi mở lại cửa sổ)',
      );
    const cancelled = () => new JobError('CANCELLED', 'Đã dừng');
    const dir = await mkdtemp(join(os.tmpdir(), 'maris-video-'));
    try {
      const maxBytes = MEDIA_LIMITS.videoMaxMb * 1024 * 1024;
      const fetchTo = async (
        what: { assetId: string } | { itemId: string },
        name: string,
        label: string,
        max: number,
      ) => {
        const dest = join(dir, name);
        try {
          await ctx.downloadTo(what, dest, max);
          return dest;
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_DOWNLOAD_FAILED',
            `Không tải được ${label}: ${(e as Error).message}`,
          );
        }
      };
      ctx.report(2, 'Tải video gốc');
      const source = await fetchTo({ assetId: input.assetId }, 'source', 'video gốc', maxBytes);
      const logo = input.logoAssetId
        ? await fetchTo(
            { assetId: input.logoAssetId },
            'logo',
            'logo',
            MEDIA_LIMITS.imageMaxMb * 1024 * 1024,
          )
        : null;
      const voice = input.voiceItemId
        ? await fetchTo({ itemId: input.voiceItemId }, 'voice', 'giọng đọc', maxBytes)
        : null;
      // Jobs queued before Sprint 87 have no music.
      let music: string | null = null;
      if (input.musicAssetId && (input.musicVolume ?? 0) > 0) {
        music = await fetchTo({ assetId: input.musicAssetId }, 'music', 'nhạc nền', maxBytes);
        try {
          if (!(await probeSound(ff.ffprobe, music)).hasAudio) throw new Error('Tệp không có tiếng');
        } catch (e) {
          throw new JobError(
            'MEDIA_AUDIO_INVALID',
            `Không đọc được nhạc nền: ${(e as Error).message}`,
          );
        }
      }
      let cues: Cue[] | null = null;
      if (input.subtitleId) {
        try {
          cues = await ctx.subtitle();
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_DOWNLOAD_FAILED',
            `Không tải được phụ đề: ${(e as Error).message}`,
          );
        }
      }

      let probe;
      try {
        probe = await probeVideo(ff.ffprobe, source);
      } catch (e) {
        throw new JobError('MEDIA_VIDEO_INVALID', `Không đọc được video: ${(e as Error).message}`);
      }
      const cut = cutRange(input, probe.durationSec, MEDIA_LIMITS.videoMaxSec);
      if (typeof cut === 'string') throw new JobError('MEDIA_VIDEO_CUT_INVALID', cut);
      // Silences are looked for once, in the sound of the cut; every output keeps the same parts.
      let parts: Part[] | null = null;
      if (input.cutSilence && (probe.hasAudio || voice)) {
        ctx.report(3, 'Tìm các khoảng lặng');
        try {
          const heard = async (over?: { file: string; originalVolume: number | null }) =>
            parseSilence(
              await detectSilence(
                ff.ffmpeg,
                silenceArgs(source, cut, SILENCE_CUT.noiseDb, SILENCE_CUT.minSec, over ?? null),
                { signal: ctx.signal, timeoutMs: 10 * 60_000 },
              ),
              cut.length,
            );
          let silences: Part[];
          if (!voice) silences = await heard();
          else if (input.voiceMix === 'mix' && probe.hasAudio)
            // Mixed with the original sound: the gaps between the read lines are judged by the voice.
            silences = voiceSilences(
              await heard({ file: voice, originalVolume: null }),
              await heard({ file: voice, originalVolume: input.originalVolume }),
              cut.length,
            );
          else silences = await heard({ file: voice, originalVolume: null });
          parts = partsToKeep(silences, cut.length, SILENCE_CUT.keepSec, SILENCE_CUT.maxParts);
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_VIDEO_FAILED',
            `Không tìm được khoảng lặng: ${(e as Error).message}`,
          );
        }
      }
      // A shaky picture is measured once, on the cut; every output is steadied from that.
      if (input.stabilize) {
        if (!(await canStabilize(ff.ffmpeg)))
          throw new JobError(
            'MEDIA_UNAVAILABLE',
            'FFmpeg trên máy này không có vid.stab nên không chống rung được (cài bản đầy đủ: winget install --id Gyan.FFmpeg -e)',
          );
        ctx.report(4, 'Đo độ rung của hình');
        try {
          await runFfmpeg(ff.ffmpeg, stabilizeDetectArgs(source, cut), {
            signal: ctx.signal,
            cwd: dir,
            onProgress: (sec) =>
              ctx.report(4, `Đo độ rung: ${Math.min(100, Math.round((sec / cut.length) * 100))}%`),
          });
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_VIDEO_FAILED',
            `Không đo được độ rung của video: ${(e as Error).message}`,
          );
        }
      }
      // The subject is looked for once, in the cut; each output's frame follows it its own way.
      let scan: ReframeScan | null = null;
      if (
        input.reframe &&
        input.fit === 'cover' &&
        input.presets.some((p) => p !== 'original' && reframeShown(probe, outputSize(p, probe)))
      ) {
        ctx.report(4, 'Tìm chủ thể trong hình');
        const fps = reframeFps(cut.length);
        try {
          scan = scanReframe(
            await captureFfmpeg(ff.ffmpeg, reframeFrameArgs(source, cut, fps), {
              signal: ctx.signal,
              maxBytes: REFRAME.width * REFRAME.height * (Math.ceil(cut.length * fps) + 8),
              timeoutMs: 10 * 60_000,
            }),
            fps,
          );
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_VIDEO_FAILED',
            `Không tìm được chủ thể trong video: ${(e as Error).message}`,
          );
        }
      }
      // Only the cues of the cut, moved to start at 0 like the output.
      const inCut = cues ? shiftCues(cues, cut.start, cut.length) : [];
      const shown = parts ? cuesThroughParts(inCut, parts) : inCut;
      if (cues) await writeFile(join(dir, SUBTITLE_FILE), toSrt(shown), 'utf8');
      ctx.report(
        5,
        'Bắt đầu xử lý',
        `Video ${probe.width}×${probe.height}, ${Math.round(probe.durationSec)} giây${probe.hasAudio ? '' : ', không có tiếng'}; giữ ${cut.length} giây từ giây ${cut.start}${
          input.cutSilence
            ? parts
              ? `; cắt khoảng lặng, bớt ${Math.round((cut.length - partsLength(parts)) * 10) / 10} giây, còn ${parts.length} đoạn nối liền`
              : '; không có khoảng lặng nào đủ dài để cắt'
            : ''
        }${input.stabilize ? '; chống rung' : ''}${scan ? '; khung hình bám theo chủ thể' : ''}${music ? '; có nhạc nền' : ''}`,
      );

      const outputs: MediaOutput[] = [];
      const steps = input.presets.length + (input.coverAtSec !== null ? 0.2 : 0);
      let firstOut: { file: string; durationSec: number } | null = null;
      for (const [i, preset] of input.presets.entries()) {
        if (ctx.signal.aborted) throw cancelled();
        const label = IMAGE_PRESET_INFO[preset].label;
        const out = join(dir, `${preset}.mp4`);
        // On a covered area every line is placed and sized for this output's frame.
        const frame = outputSize(preset, probe);
        const onCover =
          shown.length > 0 && input.subtitleStyle.position === 'cover'
            ? coverSpot(input, preset, probe, frame.width, frame.height)
            : null;
        if (onCover)
          await writeFile(
            join(dir, SUBTITLE_COVER_FILE),
            subtitlesOnCover(shown, input.subtitleStyle, frame.width, frame.height, onCover),
            'utf8',
          );
        const room = scan && preset !== 'original' ? reframeShown(probe, frame) : null;
        const followed = room ? reframePath(scan!, room.axis, room.shown) : null;
        const plan = videoArgs({
          source,
          logo,
          voice,
          music,
          subtitles: shown.length > 0,
          subtitlesOnCover: onCover !== null,
          parts,
          stabilize: input.stabilize,
          reframe:
            room && followed
              ? { axis: room.axis, path: parts ? reframeThroughParts(followed, parts) : followed }
              : null,
          out,
          preset,
          probe,
          cut,
          input,
        });
        const base = 5 + (i / steps) * 90;
        ctx.report(Math.round(base), `Đang làm video ${label}`);
        try {
          await runFfmpeg(ff.ffmpeg, plan.args, {
            signal: ctx.signal,
            cwd: dir,
            onProgress: (sec) =>
              ctx.report(
                Math.min(99, Math.round(base + (Math.min(1, sec / cut.length) * 90) / steps)),
                `Video ${label}: ${Math.min(100, Math.round((sec / cut.length) * 100))}%`,
              ),
          });
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_VIDEO_FAILED',
            `FFmpeg không làm được video ${label}: ${(e as Error).message}`,
          );
        }
        const { size } = await stat(out);
        let saved: { itemId: string };
        try {
          saved = await ctx.uploadFile(preset, `${preset}-${plan.width}x${plan.height}.mp4`, out);
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_UPLOAD_FAILED',
            `Không gửi được video ${label}: ${(e as Error).message}`,
          );
        }
        outputs.push({
          preset,
          itemId: saved.itemId,
          width: plan.width,
          height: plan.height,
          sizeBytes: size,
          durationSec: plan.durationSec,
        });
        ctx.report(
          Math.round(5 + ((i + 1) / steps) * 90),
          `Xong ${i + 1}/${input.presets.length}`,
          `Đã gửi video ${label} ${plan.width}×${plan.height} (${Math.round(size / 1024 / 1024)} MB)`,
        );
        if (!firstOut) firstOut = { file: out, durationSec: plan.durationSec };
        else await rm(out, { force: true });
      }

      if (input.coverAtSec !== null && firstOut) {
        ctx.report(96, 'Làm ảnh bìa');
        const cover = join(dir, 'cover.jpg');
        try {
          await runFfmpeg(
            ff.ffmpeg,
            coverArgs(firstOut.file, input.coverAtSec, firstOut.durationSec, cover),
            { signal: ctx.signal },
          );
          const saved = await ctx.uploadFile(VIDEO_COVER, `${input.presets[0]}-cover.jpg`, cover);
          const first = outputs[0]!;
          outputs.push({
            preset: VIDEO_COVER,
            itemId: saved.itemId,
            width: first.width,
            height: first.height,
            sizeBytes: (await stat(cover)).size,
          });
          ctx.report(99, 'Xong ảnh bìa', 'Đã gửi ảnh bìa');
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_UPLOAD_FAILED',
            `Không làm được ảnh bìa: ${(e as Error).message}`,
          );
        }
      }
      return { outputs, ffmpeg: ff.version };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async 'media.analyze'(raw, ctx) {
    const input = workerJobInputSchemas['media.analyze'].parse(raw);
    const ff = await findFfmpeg();
    if (!ff)
      throw new JobError(
        'MEDIA_UNAVAILABLE',
        'Máy này chưa cài FFmpeg (cài bằng: winget install --id Gyan.FFmpeg -e, rồi mở lại cửa sổ)',
      );
    const cancelled = () => new JobError('CANCELLED', 'Đã dừng');
    const dir = await mkdtemp(join(os.tmpdir(), 'maris-scenes-'));
    try {
      ctx.report(2, 'Tải video gốc');
      const source = join(dir, 'source');
      try {
        await ctx.downloadTo(
          { assetId: input.assetId },
          source,
          MEDIA_LIMITS.videoMaxMb * 1024 * 1024,
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_DOWNLOAD_FAILED',
          `Không tải được video gốc: ${(e as Error).message}`,
        );
      }
      let probe;
      try {
        probe = await probeVideo(ff.ffprobe, source);
      } catch (e) {
        throw new JobError('MEDIA_VIDEO_INVALID', `Không đọc được video: ${(e as Error).message}`);
      }
      ctx.report(10, 'Tìm các chỗ chuyển cảnh');
      let scenes: { start: number; end: number }[];
      try {
        const log = await detectSilence(ff.ffmpeg, sceneArgs(source, SCENE_LIMITS.threshold), {
          signal: ctx.signal,
          timeoutMs: Math.max(60_000, ctx.timeoutSec * 1000 - 180_000),
          match: SCENE_MARK,
        });
        scenes = scenesFromCuts(parseSceneCuts(log), probe.durationSec);
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_ANALYZE_FAILED',
          `Không tìm được chỗ chuyển cảnh: ${(e as Error).message}`,
        );
      }
      if (scenes.length === 0) throw new JobError('MEDIA_VIDEO_INVALID', 'Video không có hình');
      const sheet = sceneSheet(probe, scenes.length, SCENE_LIMITS.cols, SCENE_LIMITS.cellSide);
      const file = join(dir, 'scenes.jpg');
      try {
        for (const [i, s] of scenes.entries()) {
          ctx.report(
            40 + Math.round((i / scenes.length) * 45),
            `Lấy ảnh cảnh ${i + 1} / ${scenes.length}`,
          );
          // The middle of a scene shows it better than its first frame, often still in a fade.
          await runFfmpeg(
            ff.ffmpeg,
            scenePictureArgs(
              source,
              Math.min((s.start + s.end) / 2, Math.max(0, probe.durationSec - 0.1)),
              sheet,
              join(dir, `scene-${String(i).padStart(3, '0')}.jpg`),
            ),
            { signal: ctx.signal },
          );
        }
        // A scene whose frame could not be read (a broken end of file) must not shift the others.
        for (const [i] of scenes.entries())
          await stat(join(dir, `scene-${String(i).padStart(3, '0')}.jpg`));
        await runFfmpeg(ff.ffmpeg, sceneSheetArgs(join(dir, 'scene-%03d.jpg'), sheet, file), {
          signal: ctx.signal,
        });
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_ANALYZE_FAILED',
          `Không lấy được ảnh của các cảnh: ${(e as Error).message}`,
        );
      }
      ctx.report(90, 'Gửi bảng ảnh các cảnh');
      try {
        await ctx.uploadFile(VIDEO_SCENES, 'scenes.jpg', file);
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_UPLOAD_FAILED',
          `Không gửi được bảng ảnh các cảnh: ${(e as Error).message}`,
        );
      }
      ctx.report(100, `Tìm thấy ${scenes.length} cảnh`);
      return scenesResultSchema.parse({ durationSec: probe.durationSec, scenes, sheet });
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async 'media.assemble'(raw, ctx) {
    const input = workerJobInputSchemas['media.assemble'].parse(raw);
    const ff = await findFfmpeg();
    if (!ff)
      throw new JobError(
        'MEDIA_UNAVAILABLE',
        'Máy này chưa cài FFmpeg (cài bằng: winget install --id Gyan.FFmpeg -e, rồi mở lại cửa sổ)',
      );
    const cancelled = () => new JobError('CANCELLED', 'Đã dừng');
    const dir = await mkdtemp(join(os.tmpdir(), 'maris-assemble-'));
    try {
      const maxBytes = MEDIA_LIMITS.videoMaxMb * 1024 * 1024;
      const fetched = new Map<string, string>();
      const fetchTo = async (assetId: string, label: string) => {
        const had = fetched.get(assetId);
        if (had) return had;
        const dest = join(dir, `in-${fetched.size}`);
        try {
          await ctx.downloadTo({ assetId }, dest, maxBytes);
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_DOWNLOAD_FAILED',
            `Không tải được ${label}: ${(e as Error).message}`,
          );
        }
        fetched.set(assetId, dest);
        return dest;
      };
      // A video used for several parts is fetched and read once.
      const probes = new Map<string, Probe>();
      const files: {
        file: string;
        durationSec: number;
        hasAudio: boolean;
        width: number;
        height: number;
      }[] = [];
      for (const [i, c] of input.clips.entries()) {
        ctx.report(2 + Math.round((i / input.clips.length) * 8), `Tải đoạn ${i + 1}`);
        const file = await fetchTo(c.assetId, `video của đoạn ${i + 1}`);
        let probe = probes.get(file);
        if (!probe) {
          try {
            probe = await probeVideo(ff.ffprobe, file);
          } catch (e) {
            throw new JobError(
              'MEDIA_VIDEO_INVALID',
              `Không đọc được video của đoạn ${i + 1}: ${(e as Error).message}`,
            );
          }
          probes.set(file, probe);
        }
        files.push({
          file,
          durationSec: probe.durationSec,
          hasAudio: probe.hasAudio,
          width: probe.width,
          height: probe.height,
        });
      }
      const transitionSec = input.transition === 'fade' ? ASSEMBLE_LIMITS.transitionSec : 0;
      const clipParts = assembleParts(input.clips, files, ASSEMBLE_LIMITS, transitionSec);
      if (typeof clipParts === 'string') throw new JobError('MEDIA_VIDEO_CUT_INVALID', clipParts);
      // The opening and closing pictures (Sprint 103), shown still before and after the parts.
      const stillOf = async (s: { assetId: string; seconds: number } | null, label: string) =>
        s ? { file: await fetchTo(s.assetId, label), seconds: s.seconds } : null;
      if (input.intro || input.outro) ctx.report(10, 'Tải ảnh mở đầu và ảnh kết');
      const intro = await stillOf(input.intro, 'ảnh mở đầu');
      const outro = await stillOf(input.outro, 'ảnh kết');
      const parts = withStills(clipParts, intro, outro, ASSEMBLE_LIMITS, transitionSec);
      if (typeof parts === 'string') throw new JobError('MEDIA_VIDEO_CUT_INVALID', parts);
      // The owner's logo (Sprint 114), over the whole video.
      const logo = input.logoAssetId
        ? {
            file: await fetchTo(input.logoAssetId, 'logo'),
            position: input.logo?.position ?? 'top-left',
            sizePct: input.logo?.sizePct ?? 15,
            opacity: input.logo?.opacity ?? 1,
            marginPct: input.logo?.marginPct ?? 3,
          }
        : undefined;
      let music: { file: string; volume: number } | null = null;
      if (input.musicAssetId && input.musicVolume > 0) {
        ctx.report(11, 'Tải nhạc nền');
        const file = await fetchTo(input.musicAssetId, 'nhạc nền');
        try {
          if (!(await probeSound(ff.ffprobe, file)).hasAudio) throw new Error('Tệp không có tiếng');
        } catch (e) {
          throw new JobError(
            'MEDIA_AUDIO_INVALID',
            `Không đọc được nhạc nền: ${(e as Error).message}`,
          );
        }
        music = { file, volume: input.musicVolume };
      }
      let voice: { file: string; volume: number; startSec: number } | null = null;
      if (input.voiceItemId && input.voiceVolume > 0) {
        // A voice that would start after the video ends is a mistake to tell, not to hide.
        const length = assembledLength(parts, transitionSec);
        if (input.voiceStartSec >= length)
          throw new JobError(
            'MEDIA_VOICE_START_LATE',
            `Giọng đọc được đặt bắt đầu ở giây ${input.voiceStartSec} nhưng video dựng chỉ dài ${Math.round(length * 10) / 10} giây`,
          );
        ctx.report(11, 'Tải giọng đọc');
        const file = join(dir, 'voice');
        try {
          await ctx.downloadTo({ itemId: input.voiceItemId }, file, maxBytes);
        } catch (e) {
          if (ctx.signal.aborted) throw cancelled();
          throw new JobError(
            'MEDIA_DOWNLOAD_FAILED',
            `Không tải được giọng đọc: ${(e as Error).message}`,
          );
        }
        try {
          if (!(await probeSound(ff.ffprobe, file)).hasAudio) throw new Error('Tệp không có tiếng');
        } catch (e) {
          throw new JobError(
            'MEDIA_AUDIO_INVALID',
            `Không đọc được giọng đọc: ${(e as Error).message}`,
          );
        }
        voice = { file, volume: input.voiceVolume, startSec: input.voiceStartSec };
      }
      // The result's frame: the chosen one, or the first part's own.
      const size = outputSize(input.preset, probes.get(files[0]!.file)!);
      // The subtitles of the parts (Sprint 93): each fetched once, cut to its part.
      const spots = assembleSpots(parts, input.fit, size.width, size.height, transitionSec);
      const fetchedCues = new Map<string, Cue[]>();
      const partCues: ((Cue & { caption?: boolean })[] | null)[] = [];
      if (intro) partCues.push(null);
      for (const [i, c] of input.clips.entries()) {
        // A line of the script over the whole part (Sprint 110), in the video's own time.
        if (c.caption) {
          const p = parts[partCues.length]!;
          partCues.push([{ start: p.start, end: p.start + p.length, text: c.caption, caption: true }]);
          continue;
        }
        if (!c.subtitleId) {
          partCues.push(null);
          continue;
        }
        let cues = fetchedCues.get(c.subtitleId);
        if (!cues) {
          try {
            cues = await ctx.subtitle(c.subtitleId);
          } catch (e) {
            if (ctx.signal.aborted) throw cancelled();
            throw new JobError(
              'MEDIA_DOWNLOAD_FAILED',
              `Không tải được phụ đề của đoạn ${i + 1}: ${(e as Error).message}`,
            );
          }
          fetchedCues.set(c.subtitleId, cues);
        }
        partCues.push(cues);
      }
      if (outro) partCues.push(null);
      const lines = assembleCues(parts, partCues, spots, transitionSec);
      const out = join(dir, 'assembled.mp4');
      const plan = assembleArgs({
        parts,
        music,
        voice,
        duck: input.duckMusic,
        clipVolume: input.clipVolume,
        ...size,
        fit: input.fit,
        background: input.background,
        quality: input.quality,
        transitionSec,
        texts: input.texts.length > 0 || lines.length > 0,
        ...(logo ? { logo } : {}),
        out,
      });
      if (input.texts.length > 0 || lines.length > 0)
        await writeFile(
          join(dir, ASSEMBLE_TEXT_FILE),
          assembleTexts(
            input.texts,
            size.width,
            size.height,
            plan.durationSec,
            spots,
            lines,
            {
              color: input.textColor,
              outline: input.textOutline,
            },
            input.captionAt ?? 'band',
          ),
          'utf8',
        );
      ctx.report(
        12,
        `Dựng ${clipParts.length} đoạn`,
        `Video dựng ${size.width}×${size.height}, ${clipParts.length} đoạn${intro ? ', ảnh mở đầu' : ''}${outro ? ', ảnh kết' : ''}, ${Math.round(plan.durationSec * 10) / 10} giây${music ? ', có nhạc nền' : ''}${voice ? ', có giọng đọc' : ''}`,
      );
      try {
        await runFfmpeg(ff.ffmpeg, plan.args, {
          signal: ctx.signal,
          // The texts file is named without its folder (a Windows path would break the filter).
          cwd: dir,
          onProgress: (sec) =>
            ctx.report(
              Math.min(94, Math.round(12 + Math.min(1, sec / plan.durationSec) * 82)),
              `Dựng video: ${Math.min(100, Math.round((sec / plan.durationSec) * 100))}%`,
            ),
        });
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_VIDEO_FAILED',
          `FFmpeg không dựng được video: ${(e as Error).message}`,
        );
      }
      const { size: sizeBytes } = await stat(out);
      ctx.report(95, 'Gửi video đã dựng');
      let saved: { itemId: string };
      try {
        saved = await ctx.uploadFile(
          VIDEO_ASSEMBLED,
          `assembled-${size.width}x${size.height}.mp4`,
          out,
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_UPLOAD_FAILED',
          `Không gửi được video đã dựng: ${(e as Error).message}`,
        );
      }
      ctx.report(100, 'Xong', `Đã gửi video dựng (${Math.round(sizeBytes / 1024 / 1024)} MB)`);
      return {
        outputs: [
          {
            preset: VIDEO_ASSEMBLED,
            itemId: saved.itemId,
            ...size,
            sizeBytes,
            durationSec: plan.durationSec,
          },
        ],
        ffmpeg: ff.version,
      };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async 'media.find_text'(raw, ctx) {
    const input = workerJobInputSchemas['media.find_text'].parse(raw);
    const ff = await findFfmpeg();
    if (!ff)
      throw new JobError(
        'MEDIA_UNAVAILABLE',
        'Máy này chưa cài FFmpeg (cài bằng: winget install --id Gyan.FFmpeg -e, rồi mở lại cửa sổ)',
      );
    if (!(await mediaAiReady('text')))
      throw new JobError(
        'MEDIA_AI_UNAVAILABLE',
        (await mediaAiProblem('text')) ?? 'Media AI chưa sẵn sàng',
      );
    const cancelled = () => new JobError('CANCELLED', 'Đã dừng');
    const dir = await mkdtemp(join(os.tmpdir(), 'maris-text-'));
    try {
      ctx.report(2, 'Tải video gốc');
      const source = join(dir, 'source');
      try {
        await ctx.downloadTo(
          { assetId: input.assetId },
          source,
          MEDIA_LIMITS.videoMaxMb * 1024 * 1024,
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_DOWNLOAD_FAILED',
          `Không tải được video gốc: ${(e as Error).message}`,
        );
      }
      let probe;
      try {
        probe = await probeVideo(ff.ffprobe, source);
      } catch (e) {
        throw new JobError('MEDIA_VIDEO_INVALID', `Không đọc được video: ${(e as Error).message}`);
      }
      const size = textFrameSize(probe, FIND_TEXT.maxSide);
      const frameBytes = size.width * size.height * 3;
      ctx.report(10, 'Lấy các khung hình');
      const wanted = textFrameCount(probe.durationSec);
      let frames: Buffer;
      try {
        frames = await captureFfmpeg(
          ff.ffmpeg,
          textFrameArgs(source, size, probe.durationSec, wanted),
          { signal: ctx.signal, maxBytes: frameBytes * wanted, timeoutMs: 5 * 60_000 },
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_VIDEO_INVALID',
          `Không lấy được khung hình: ${(e as Error).message}`,
        );
      }
      await rm(source, { force: true });
      const count = Math.floor(frames.length / frameBytes);
      if (count < 1) throw new JobError('MEDIA_VIDEO_INVALID', 'Video không có hình');
      ctx.report(30, 'Đang tìm chữ trong hình');
      let out: Buffer;
      try {
        out = await runMediaAi(
          'find_text',
          frames.subarray(0, count * frameBytes),
          ctx.signal,
          Math.max(60_000, ctx.timeoutSec * 1000 - 120_000),
          {
            frame: size,
            onProgress: (done) =>
              ctx.report(
                Math.min(95, 30 + Math.round((done / count) * 65)),
                `Đã xem ${done} / ${count} khung hình`,
              ),
          },
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError('MEDIA_FIND_TEXT_FAILED', `Không tìm được chữ: ${(e as Error).message}`);
      }
      try {
        const found = textAreasResultSchema.parse(JSON.parse(out.toString('utf8')));
        // The colour around each area, so the cover can be a plain band of the picture's own colour.
        const result = {
          ...found,
          areas: found.areas.map((a) => {
            const color = surroundColor(frames, size, count, a);
            // How plain the picture around it is, for the cleanest way to hide it (Sprint 102).
            const busy = surroundBusy(frames, size, count, a);
            // When the text shows, in seconds (Sprint 96): Media AI says in which frames.
            const when =
              a.first !== undefined && a.last !== undefined
                ? textAreaSeconds(a.first, a.last, count, probe.durationSec)
                : {};
            // Each line's piece, in seconds (Sprint 104).
            // How plain the picture around each line is (Sprint 105), for telling clean scenes.
            const pieces = a.pieces?.map((p) => {
              const around = surroundBusy(frames, size, count, p);
              // The colour around this line while it shows (Sprint 111), for a band over it.
              const tint = surroundColor(frames, size, count, p);
              return {
                ...p,
                ...textPieceSeconds(p.first, p.last, count, probe.durationSec),
                ...(around !== null ? { busy: around } : {}),
                ...(tint ? { color: tint } : {}),
              };
            });
            return {
              ...a,
              ...(color ? { color } : {}),
              ...(busy !== null ? { busy } : {}),
              ...when,
              ...(pieces ? { pieces } : {}),
            };
          }),
        };
        ctx.report(100, `Tìm thấy ${result.areas.length} vùng có chữ`);
        return result;
      } catch {
        throw new JobError('MEDIA_FIND_TEXT_FAILED', 'Media AI trả kết quả không đọc được');
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async 'media.transcribe'(raw, ctx) {
    const input = workerJobInputSchemas['media.transcribe'].parse(raw);
    const ff = await findFfmpeg();
    if (!ff)
      throw new JobError(
        'MEDIA_UNAVAILABLE',
        'Máy này chưa cài FFmpeg (cài bằng: winget install --id Gyan.FFmpeg -e, rồi mở lại cửa sổ)',
      );
    if (!(await mediaAiReady('speech')))
      throw new JobError(
        'MEDIA_AI_UNAVAILABLE',
        (await mediaAiProblem('speech')) ?? 'Media AI chưa sẵn sàng',
      );
    const cancelled = () => new JobError('CANCELLED', 'Đã dừng');
    const dir = await mkdtemp(join(os.tmpdir(), 'maris-speech-'));
    try {
      ctx.report(2, 'Tải video hoặc âm thanh gốc');
      const source = join(dir, 'source');
      try {
        await ctx.downloadTo(
          { assetId: input.assetId },
          source,
          MEDIA_LIMITS.videoMaxMb * 1024 * 1024,
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_DOWNLOAD_FAILED',
          `Không tải được tệp gốc: ${(e as Error).message}`,
        );
      }
      let probe;
      try {
        probe = await probeSound(ff.ffprobe, source);
      } catch (e) {
        throw new JobError('MEDIA_VIDEO_INVALID', `Không đọc được tệp: ${(e as Error).message}`);
      }
      if (!probe.hasAudio) throw new JobError('MEDIA_NO_AUDIO', 'Tệp này không có tiếng');
      const maxSec = SUBTITLE_LIMITS.transcribeMaxMin * 60;
      if (probe.durationSec > maxSec + 1)
        throw new JobError(
          'MEDIA_TOO_LONG',
          `Tệp dài hơn ${SUBTITLE_LIMITS.transcribeMaxMin} phút, cắt ngắn trước khi làm phụ đề`,
        );
      const total = probe.durationSec;
      ctx.report(5, 'Tách tiếng', `Dài ${Math.round(total)} giây`);
      const wav = join(dir, 'speech.wav');
      try {
        await runFfmpeg(ff.ffmpeg, speechArgs(source, wav, maxSec), { signal: ctx.signal });
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError('MEDIA_AUDIO_FAILED', `Không tách được tiếng: ${(e as Error).message}`);
      }
      await rm(source, { force: true });
      const audio = await readFile(wav);
      await rm(wav, { force: true });
      ctx.report(10, 'Đang nhận dạng lời nói');
      const started = Date.now();
      let out: Buffer;
      try {
        out = await runMediaAi(
          'transcribe',
          audio,
          ctx.signal,
          Math.max(60_000, ctx.timeoutSec * 1000 - (Date.now() - started) - 60_000),
          {
            language: input.language,
            onProgress: (sec) =>
              ctx.report(
                Math.min(95, 10 + Math.round((Math.min(sec, total) / total) * 85)),
                `Đã nghe ${clockText(sec)} / ${clockText(total)}`,
              ),
          },
        );
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError(
          'MEDIA_TRANSCRIBE_FAILED',
          `Không nhận dạng được: ${(e as Error).message}`,
        );
      }
      let result: TranscriptResult;
      try {
        result = transcriptResultSchema.parse(JSON.parse(out.toString('utf8')));
      } catch {
        throw new JobError('MEDIA_TRANSCRIBE_FAILED', 'Media AI trả kết quả không đọc được');
      }
      let saved: { cues: number };
      try {
        saved = await ctx.sendTranscript(result);
      } catch (e) {
        if (ctx.signal.aborted) throw cancelled();
        throw new JobError('MEDIA_UPLOAD_FAILED', `Không gửi được phụ đề: ${(e as Error).message}`);
      }
      const secs = Math.round((Date.now() - started) / 1000);
      ctx.report(
        100,
        'Đã gửi phụ đề',
        `${saved.cues} dòng, ngôn ngữ ${result.language}, nhận dạng mất ${secs} giây`,
      );
      return {
        subtitleId: input.subtitleId,
        language: result.language,
        durationSec: result.durationSec,
        cues: saved.cues,
        seconds: secs,
      };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },
};

/** 75 -> "1:15", 3725 -> "1:02:05". */
function clockText(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const t = `${Math.floor((s % 3600) / 60)}:${String(s % 60).padStart(2, '0')}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${t.padStart(5, '0')}` : t;
}

/** Models installed in Ollama on this machine, or null when Ollama is not running. */
export async function ollamaModels(): Promise<string[] | null> {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return null;
    const body = (await r.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((m) => m.name).slice(0, 50);
  } catch {
    return null;
  }
}

/** What this version of the worker understands of a video job, beyond the job kind. */
export const VIDEO_FEATURES: WorkerFeature[] = [
  'media.video.subtitles',
  'media.video.covers',
  'media.video.subtitle_on_cover',
  'media.video.silence_cut',
  'media.video.silence_cut_voice',
  'media.video.color',
  'media.video.reframe',
  'media.video.music',
  'media.cover_times',
  'media.cover_erase',
  'media.cover_pieces',
  'media.cover_bands',
];
/** The newer fields of an assembly job this worker knows (Sprint 62). */
export const ASSEMBLE_FEATURES: WorkerFeature[] = [
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
  'media.assemble.text_on_cover',
  'media.assemble.subtitles',
  'media.assemble.text_color',
  'media.assemble.stills',
  'media.assemble.captions',
  'media.assemble.caption_place',
  'media.assemble.logo',
];

/**
 * Job kinds this machine can run now. Code runs only when the owner of the machine started the
 * worker with --allow-code and Docker is running.
 */
export async function capabilities(opts: {
  allowCode: boolean;
}): Promise<(WorkerJobKind | WorkerFeature)[]> {
  const kinds: (WorkerJobKind | WorkerFeature)[] = ['diagnostics', 'test.wait'];
  const models = await ollamaModels();
  if (models && models.length > 0) kinds.push('ollama.generate');
  // Test runs of the Development Studio also run code (a repository's), in Docker.
  if (opts.allowCode && (await dockerAvailable())) kinds.push('code.run', 'dev.test');
  if (await loadSharp()) kinds.push('media.image');
  // The features tell MARIS this worker knows the newer fields of a video job (WORKER_FEATURES).
  const ff = await findFfmpeg();
  if (ff) kinds.push('media.video', ...VIDEO_FEATURES);
  // Steadying a shaky picture needs an FFmpeg built with vid.stab; without it such jobs go elsewhere.
  if (ff && (await canStabilize(ff.ffmpeg))) kinds.push('media.video.stabilize');
  if (await mediaAiReady()) kinds.push('media.ai.image', 'media.ai.image.scene', 'media.ai.image.layout');
  if ((await findFfmpeg()) && (await mediaAiReady('speech'))) kinds.push('media.transcribe');
  if ((await findFfmpeg()) && (await mediaAiReady('text'))) kinds.push('media.find_text');
  if (await findFfmpeg()) kinds.push('media.analyze', 'media.assemble', ...ASSEMBLE_FEATURES);
  return kinds;
}

/** Asks for work, runs it with the handlers above, reports progress, and finishes it. */
export class JobRunner {
  private running = new Map<string, AbortController>();
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly server: string,
    private readonly token: string,
    private readonly say: (msg: string) => void,
  ) {}

  /** What this program can do now, said with every claim (kept up to date by the caller). */
  capabilities: string[] = [];

  start(): void {
    void this.poll();
  }

  /** Stops asking for work and stops the jobs that are running (they go back to the queue). */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const c of this.running.values()) c.abort();
  }

  get busy(): number {
    return this.running.size;
  }

  private async poll(): Promise<void> {
    let wait = JOB_POLL_SEC;
    if (!this.stopped && this.running.size < LOCAL_MAX) {
      try {
        const r = await claimJob(this.server, this.token, this.capabilities);
        wait = r.pollSec;
        if (r.job) {
          void this.run(r.job);
          wait = 0.2; // there may be more
        }
      } catch (e) {
        if (e instanceof ServerError && e.status === 401) return; // the heartbeat loop reports this
        wait = JOB_POLL_SEC * 2;
      }
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), wait * 1000);
  }

  private async run(job: AgentJob): Promise<void> {
    const handler = HANDLERS[job.kind];
    const controller = new AbortController();
    this.running.set(job.id, controller);
    this.say(`Nhận việc ${job.kind} (${job.id.slice(-6)})`);
    let progress: number | undefined;
    let note: string | undefined;
    let logs: { level: 'info' | 'warning' | 'error'; message: string }[] = [];
    let cancelledByServer = false;

    const send = async () => {
      const batch = logs;
      logs = [];
      try {
        const r = await jobProgress(this.server, this.token, job.id, {
          progress,
          note,
          logs: batch,
        });
        if (r.cancel) {
          cancelledByServer = true;
          controller.abort();
        }
      } catch {
        /* the lease covers a missed report */
      }
    };
    const reporter = setInterval(() => void send(), REPORT_SEC * 1000);
    const limit = setTimeout(() => controller.abort(), job.timeoutSec * 1000);

    let outcome: Parameters<typeof finishJob>[3];
    try {
      if (!handler)
        throw new JobError('KIND_UNSUPPORTED', `Worker này không chạy được việc ${job.kind}`);
      const result = await handler(job.input, {
        signal: controller.signal,
        server: this.server,
        timeoutSec: job.timeoutSec,
        download: (assetId, maxBytes) =>
          downloadJobFile(this.server, this.token, job.id, assetId, maxBytes, controller.signal),
        downloadTo: (what, dest, maxBytes) =>
          downloadJobFileTo(
            this.server,
            this.token,
            job.id,
            what,
            dest,
            maxBytes,
            controller.signal,
          ),
        uploadFile: (preset, fileName, file) =>
          uploadJobOutputFile(
            this.server,
            this.token,
            job.id,
            preset,
            fileName,
            file,
            controller.signal,
          ),
        uploadPreview: (index, data) =>
          uploadDemoPreview(this.server, this.token, job.id, index, data, controller.signal),
        uploadEdit: (stage, fileName, data) =>
          uploadEditResult(
            this.server,
            this.token,
            job.id,
            stage,
            fileName,
            data,
            controller.signal,
          ),
        sendTranscript: (result) =>
          sendTranscript(this.server, this.token, job.id, result, controller.signal),
        subtitle: (subtitleId?: string) =>
          fetchJobSubtitle(this.server, this.token, job.id, controller.signal, subtitleId),
        upload: (preset, fileName, data) =>
          uploadJobOutput(
            this.server,
            this.token,
            job.id,
            preset,
            fileName,
            data,
            controller.signal,
          ),
        report: (p, n, line) => {
          if (p !== undefined) progress = p;
          if (n !== undefined) note = n;
          if (line && logs.length < 20) logs.push({ level: 'info', message: line });
        },
      });
      outcome = { status: 'completed', result, logs };
    } catch (e) {
      const stopped = controller.signal.aborted;
      outcome = stopped
        ? { status: 'cancelled', errorCode: cancelledByServer ? 'CANCELLED' : 'JOB_TIMEOUT', logs }
        : {
            status: 'failed',
            errorCode: e instanceof JobError ? e.code : 'JOB_FAILED',
            errorMessage: (e as Error).message.slice(0, 1000),
            ...(e instanceof JobError && e.result !== undefined ? { result: e.result } : {}),
            logs,
          };
    } finally {
      clearInterval(reporter);
      clearTimeout(limit);
      this.running.delete(job.id);
    }
    // When this program is closing, leave the job to its lease so it goes to another worker.
    if (this.stopped && outcome.status === 'cancelled') return;
    try {
      await finishJob(this.server, this.token, job.id, outcome);
    } catch (e) {
      this.say(`Không gửi được kết quả việc ${job.id.slice(-6)}: ${(e as Error).message}`);
    }
    const label =
      outcome.status === 'completed' ? 'xong' : outcome.status === 'cancelled' ? 'đã dừng' : 'lỗi';
    this.say(`Việc ${job.kind} (${job.id.slice(-6)}) ${label}`);
  }
}
