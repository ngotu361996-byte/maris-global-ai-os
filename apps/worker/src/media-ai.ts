import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MODEL_PACK_INFO,
  TRANSCRIBE_LANGUAGES,
  type ModelPack,
  type TranscribeLanguage,
} from '@maris/contracts';
import { configDir } from './config';
import { AGENT_VERSION } from './metrics';
import { dockerAvailable } from './sandbox';

/**
 * Media AI on this machine (Sprint 52): a Docker image with the AI models' runtime (built here from
 * media-ai/Dockerfile) and model packs downloaded once and checked against the SHA-256 in MARIS.
 * A job never names a file, a model or a command: it only picks an operation of run.py, and the
 * container runs without network, read-only, with the pack mounted read-only.
 */
/**
 * The image's tag: the worker version and a hash of the files it is built from, so a worker whose
 * Media AI changed (Sprint 53 added speech) builds the new image instead of using the old one.
 */
function imageTag(): string {
  try {
    const h = createHash('sha256');
    for (const f of ['Dockerfile', 'run.py'])
      h.update(
        readFileSync(path.join(__dirname, '..', 'media-ai', f), 'utf8').replace(/\r\n/g, '\n'),
      );
    return `${AGENT_VERSION}-${h.digest('hex').slice(0, 8)}`;
  } catch {
    return AGENT_VERSION;
  }
}
export const MEDIA_AI_REPO = 'maris/media-ai';
export const MEDIA_AI_IMAGE = process.env.MARIS_MEDIA_AI_IMAGE ?? `${MEDIA_AI_REPO}:${imageTag()}`;
export const MEDIA_AI_OPS = ['remove_bg', 'upscale', 'transcribe', 'find_text'] as const;
export type MediaAiOp = (typeof MEDIA_AI_OPS)[number];
/** The model pack each operation reads (mounted read-only at /models). */
export const OP_PACK: Record<MediaAiOp, ModelPack> = {
  remove_bg: 'image-basic',
  upscale: 'image-basic',
  transcribe: 'speech',
  find_text: 'text',
};
/**
 * Limits of one Media AI run. Background removal (BiRefNet at 1024×1024 on the CPU) peaks at about
 * 6.7 GB, so Docker must be able to give a container 8 GB.
 */
export const MEDIA_AI_LIMITS = { memoryMb: 8192, outputMaxBytes: 256 * 1024 * 1024, pids: 64 };

export function modelsDir(): string {
  return process.env.MARIS_MODELS_DIR ?? path.join(configDir(), 'models');
}
const packDir = (pack: ModelPack) => path.join(modelsDir(), pack);
const MARKER = 'pack.json';

const docker = (args: string[], timeoutMs: number) =>
  new Promise<{ ok: boolean; out: string }>((resolve) =>
    execFile(
      'docker',
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, out) => resolve({ ok: !err, out: String(out).trim() }),
    ),
  );

/** Is every file of the pack here and checked (the SHA-256 noted when it was downloaded)? */
export async function packReady(pack: ModelPack): Promise<boolean> {
  try {
    const marker = JSON.parse(await readFile(path.join(packDir(pack), MARKER), 'utf8')) as Record<
      string,
      string
    >;
    for (const f of MODEL_PACK_INFO[pack].files) {
      if (marker[f.name] !== f.sha256) return false;
      if ((await stat(path.join(packDir(pack), f.name))).size !== f.bytes) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function imageReady(): Promise<boolean> {
  return (await docker(['image', 'inspect', MEDIA_AI_IMAGE], 15_000)).ok;
}

/** The memory Docker can give containers on this machine, in MB (Docker Desktop: its WSL limit). */
export async function dockerMemoryMb(): Promise<number | null> {
  const r = await docker(['info', '--format', '{{.MemTotal}}'], 15_000);
  const bytes = Number(r.out);
  return r.ok && bytes > 0 ? Math.floor(bytes / 1024 / 1024) : null;
}

/** Why this machine cannot run the jobs of this model pack now, or null when it can. */
export async function mediaAiProblem(pack: ModelPack = 'image-basic'): Promise<string | null> {
  if (!(await dockerAvailable())) return 'Docker chưa chạy. Mở Docker Desktop.';
  if (!(await imageReady()) || !(await packReady(pack)))
    return `Chưa cài Media AI${pack === 'image-basic' ? '' : ` (gói ${MODEL_PACK_INFO[pack].label})`}. Cài bằng: media-ai setup (cần Docker).`;
  const mem = await dockerMemoryMb();
  if (mem !== null && mem < MEDIA_AI_LIMITS.memoryMb)
    return (
      `Docker chỉ có ${(mem / 1024).toFixed(1)} GB bộ nhớ, Media AI cần ${MEDIA_AI_LIMITS.memoryMb / 1024} GB. ` +
      'Tăng bộ nhớ cho Docker (xem docs/WORKER.md, mục Media AI) rồi chạy lại Worker.'
    );
  return null;
}

/** Can this machine run the jobs of this model pack now? */
export async function mediaAiReady(pack: ModelPack = 'image-basic'): Promise<boolean> {
  return (await mediaAiProblem(pack)) === null;
}

/** Downloads one file, hashing it on the way; it gets its real name only when the hash matches. */
async function download(
  url: string,
  dest: string,
  sha256: string,
  bytes: number,
  say: (m: string) => void,
) {
  const part = `${dest}.part`;
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`tải ${url} lỗi HTTP ${res.status}`);
  const hash = createHash('sha256');
  const out = createWriteStream(part);
  let size = 0;
  let shown = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > bytes) throw new Error(`${path.basename(dest)} lớn hơn ${bytes} byte`);
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise<void>((r) => out.once('drain', () => r()));
      const pct = Math.floor((size / bytes) * 10) * 10;
      if (pct > shown) {
        shown = pct;
        say(`  ${path.basename(dest)}: ${pct}%`);
      }
    }
  } finally {
    await new Promise<void>((r) => out.end(() => r()));
  }
  const got = hash.digest('hex');
  if (got !== sha256 || size !== bytes) {
    await rm(part, { force: true });
    throw new Error(`${path.basename(dest)} không khớp SHA-256 (nhận ${got}), đã xóa`);
  }
  await rename(part, dest);
}

/** Downloads and checks a model pack (only the files not already checked). */
export async function pullPack(pack: ModelPack, say: (m: string) => void): Promise<void> {
  const info = MODEL_PACK_INFO[pack];
  const dir = packDir(pack);
  await mkdir(dir, { recursive: true });
  const marker: Record<string, string> = {};
  try {
    Object.assign(marker, JSON.parse(await readFile(path.join(dir, MARKER), 'utf8')));
  } catch {
    /* first time */
  }
  for (const f of info.files) {
    const dest = path.join(dir, f.name);
    const have = await stat(dest).catch(() => null);
    if (have?.size === f.bytes && marker[f.name] === f.sha256) continue;
    say(`Tải ${f.name} (${Math.round(f.bytes / 1e6)} MB, giấy phép ${f.license}, ${f.source})`);
    await download(f.url, dest, f.sha256, f.bytes, say);
    marker[f.name] = f.sha256;
    await writeFile(path.join(dir, MARKER), `${JSON.stringify(marker, null, 2)}\n`);
  }
}

/** Builds the Media AI image from the Dockerfile shipped with this worker. */
export async function buildImage(say: (m: string) => void, caFile?: string): Promise<void> {
  const dir = path.join(__dirname, '..', 'media-ai');
  say(`Dựng ảnh Docker ${MEDIA_AI_IMAGE} (cần Internet lần đầu)…`);
  const args = [
    'build',
    '-t',
    MEDIA_AI_IMAGE,
    ...(caFile ? ['--secret', `id=ca,src=${caFile}`] : []),
    dir,
  ];
  const r = await docker(args, 30 * 60_000);
  if (!r.ok)
    throw new Error('Không dựng được ảnh Media AI. Xem Docker Desktop đã chạy và máy có Internet.');
}

/** The docker arguments of one run. Exported for tests. */
export function mediaAiArgs(
  op: MediaAiOp,
  name: string,
  language?: TranscribeLanguage,
  frame?: { width: number; height: number },
): string[] {
  if (!MEDIA_AI_OPS.includes(op)) throw new Error(`Thao tác không có: ${op}`);
  const extra: string[] = [];
  if (op === 'transcribe') {
    if (!TRANSCRIBE_LANGUAGES.includes(language ?? 'auto'))
      throw new Error(`Ngôn ngữ không có: ${language}`);
    extra.push(language ?? 'auto');
  }
  if (op === 'find_text') {
    const ok = (n: number | undefined) => Number.isInteger(n) && n! >= 32 && n! <= 960;
    if (!frame || !ok(frame.width) || !ok(frame.height))
      throw new Error('Cỡ khung hình không hợp lệ');
    extra.push(String(frame.width), String(frame.height));
  }
  return [
    'run',
    '--rm',
    '-i',
    '--name',
    name,
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=512m',
    '--memory',
    `${MEDIA_AI_LIMITS.memoryMb}m`,
    '--memory-swap',
    `${MEDIA_AI_LIMITS.memoryMb}m`,
    '--cpus',
    String(Math.max(1, Math.min(8, os.cpus().length - 1))),
    '--pids-limit',
    String(MEDIA_AI_LIMITS.pids),
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    '65534:65534',
    '--env',
    'HOME=/tmp',
    '--log-driver',
    'none',
    '--mount',
    `type=bind,src=${packDir(OP_PACK[op])},dst=/models,readonly`,
    MEDIA_AI_IMAGE,
    op,
    ...extra,
  ];
}

/**
 * Runs one operation in the Media AI container: an image in, a PNG out (remove_bg, upscale), or a
 * WAV in, JSON out (transcribe, which reports the seconds of sound it has done), or raw frames in,
 * JSON out (find_text, which reports the frames it has done).
 */
export function runMediaAi(
  op: MediaAiOp,
  input: Buffer,
  signal: AbortSignal,
  timeoutMs: number,
  opts: {
    language?: TranscribeLanguage;
    frame?: { width: number; height: number };
    onProgress?: (done: number) => void;
  } = {},
): Promise<Buffer> {
  const name = `maris-media-ai-${process.pid}-${Date.now().toString(36)}`;
  return new Promise((resolve, reject) => {
    const child = spawn('docker', mediaAiArgs(op, name, opts.language, opts.frame), {
      windowsHide: true,
    });
    const out: Buffer[] = [];
    let size = 0;
    let err = '';
    let killed: string | null = null;
    const kill = (why: string) => {
      if (killed) return;
      killed = why;
      execFile('docker', ['kill', name], { windowsHide: true }, () => undefined);
      child.kill();
    };
    const timer = setTimeout(() => kill('Media AI chạy quá thời gian'), timeoutMs);
    const onAbort = () => kill('Đã dừng');
    signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MEDIA_AI_LIMITS.outputMaxBytes) return kill('Kết quả Media AI quá lớn');
      out.push(c);
    });
    let partial = '';
    child.stderr.on('data', (c: Buffer) => {
      const lines = (partial + c.toString('utf8')).split('\n');
      partial = lines.pop() ?? '';
      for (const line of lines) {
        const m = /^progress (\d+(?:\.\d+)?)$/.exec(line.trim());
        if (m) opts.onProgress?.(Number(m[1]));
        else if (err.length < 4000) err += `${line}\n`;
      }
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (killed) return reject(new Error(killed));
      if (code === 137)
        return reject(new Error(`Media AI hết bộ nhớ (giới hạn ${MEDIA_AI_LIMITS.memoryMb} MB)`));
      if (partial && err.length < 4000) err += partial;
      if (code !== 0) {
        const msg = err
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.includes('[W:onnxruntime'))
          .pop();
        return reject(new Error(msg || `Media AI thoát với mã ${code}`));
      }
      resolve(Buffer.concat(out));
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}
