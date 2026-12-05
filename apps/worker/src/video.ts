import { execFile, spawn } from 'node:child_process';
import {
  IMAGE_PRESET_INFO,
  type AssembleCaptionPlace,
  type CoverPiece,
  type SubtitleStyle,
  type VideoCover,
  type VideoColor,
  type VideoPreset,
  type WorkerJobInput,
} from '@maris/contracts';

export type VideoInput = WorkerJobInput<'media.video'>;

export interface Ffmpeg {
  ffmpeg: string;
  ffprobe: string;
  version: string;
}

/** The largest side an output keeps when the size is left as the original (4K). */
const ORIGINAL_MAX_SIDE = 3840;

function run(bin: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(
      bin,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, out) => (err ? reject(err) : resolve(String(out))),
    ),
  );
}

let found: Promise<Ffmpeg | null> | undefined;

/**
 * FFmpeg and ffprobe on this machine: FFMPEG_PATH and FFPROBE_PATH when set, else the ones on
 * PATH. Null when they do not run (then no video jobs are taken).
 */
export function findFfmpeg(): Promise<Ffmpeg | null> {
  found ??= (async () => {
    const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
    const ffprobe =
      process.env.FFPROBE_PATH ||
      (process.env.FFMPEG_PATH
        ? process.env.FFMPEG_PATH.replace(
            /ffmpeg(\.exe)?$/i,
            (_m, exe: string) => `ffprobe${exe ?? ''}`,
          )
        : 'ffprobe');
    try {
      const out = await run(ffmpeg, ['-hide_banner', '-version'], 10_000);
      await run(ffprobe, ['-hide_banner', '-version'], 10_000);
      const encoders = await run(ffmpeg, ['-hide_banner', '-encoders'], 10_000);
      if (!/libx264/.test(encoders)) return null;
      return { ffmpeg, ffprobe, version: /ffmpeg version (\S+)/.exec(out)?.[1] ?? 'unknown' };
    } catch {
      return null;
    }
  })();
  return found;
}

export interface Probe {
  durationSec: number;
  /** Size as shown, after the phone's rotation is applied. */
  width: number;
  height: number;
  hasAudio: boolean;
  /** Frames a second, when the file says so. */
  fps?: number;
}

/** Reads a video's length, size, rotation and whether it has sound. */
export async function probeVideo(ffprobe: string, file: string): Promise<Probe> {
  const out = await run(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
    60_000,
  );
  return parseProbe(out);
}

interface ProbeJson {
  streams?: {
    codec_type?: string;
    width?: number;
    height?: number;
    duration?: string;
    avg_frame_rate?: string;
    tags?: { rotate?: string };
    side_data_list?: { rotation?: number }[];
  }[];
  format?: { duration?: string };
}

export function parseProbe(json: string): Probe {
  const data = JSON.parse(json) as ProbeJson;
  const streams = data.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && s.width && s.height);
  if (!v) throw new Error('Tệp không có hình video');
  const rotation = Number(
    v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0,
  );
  const turned = Math.abs(rotation) % 180 === 90;
  const durationSec = Number(data.format?.duration ?? v.duration ?? NaN);
  if (!Number.isFinite(durationSec) || durationSec <= 0)
    throw new Error('Không đọc được độ dài video');
  const [num, den] = (v.avg_frame_rate ?? '').split('/').map(Number);
  const fps = num && den ? num / den : NaN;
  return {
    durationSec,
    width: turned ? v.height! : v.width!,
    height: turned ? v.width! : v.height!,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    ...(Number.isFinite(fps) && fps >= 1 && fps <= 240 ? { fps } : {}),
  };
}

/** Length and sound of any media file (a video, or an audio file with no picture). */
export async function probeSound(
  ffprobe: string,
  file: string,
): Promise<{ durationSec: number; hasAudio: boolean }> {
  const out = await run(
    ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
    60_000,
  );
  const data = JSON.parse(out) as ProbeJson;
  const durationSec = Number(data.format?.duration ?? NaN);
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('Không đọc được độ dài');
  return { durationSec, hasAudio: (data.streams ?? []).some((s) => s.codec_type === 'audio') };
}

/** FFmpeg arguments to take the sound as 16 kHz mono 16-bit WAV, what Whisper reads. */
export function speechArgs(source: string, out: string, maxSec: number): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-v',
    'error',
    '-i',
    source,
    '-t',
    String(maxSec),
    '-vn',
    '-map',
    '0:a:0',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-sample_fmt',
    's16',
    '-map_metadata',
    '-1',
    '-f',
    'wav',
    '-progress',
    'pipe:1',
    out,
  ];
}

/** File name of the subtitles a video job prints; FFmpeg runs in the job's folder to read it. */
export const SUBTITLE_FILE = 'subtitles.srt';
const SUBTITLE_FONT_SIZE: Record<SubtitleStyle['size'], number> = {
  small: 14,
  medium: 18,
  large: 24,
};

/** libass alignment (numeric keypad): bottom, middle and top centre. */
const SUBTITLE_ALIGNMENT = { bottom: 2, middle: 5, top: 8, cover: 2 } as const;

/**
 * The subtitles filter. libass sizes text against the frame height (288 units), so on a tall frame
 * the size is scaled down to the width, to fit the same number of words on a line.
 */
export function subtitleFilter(
  style: SubtitleStyle,
  width: number,
  height: number,
  /** For the position 'cover': the middle of the covered area, in percent of the output's height. */
  coverMidPct?: number | null,
): string {
  const size = Math.max(
    8,
    Math.round(SUBTITLE_FONT_SIZE[style.size] * Math.min(1, width / height / (16 / 9) + 0.25)),
  );
  // libass measures against a frame 288 units high; text of one line sits around the middle of the
  // covered area. Without an area inside the picture the subtitles stay at the bottom.
  let marginV = 16;
  if (style.position === 'cover' && coverMidPct != null)
    marginV = Math.max(
      4,
      Math.min(270 - size, Math.round(((100 - coverMidPct) / 100) * 288 - size * 0.6)),
    );
  const force = [
    'FontName=Arial',
    `FontSize=${size}`,
    'PrimaryColour=&H00FFFFFF',
    'OutlineColour=&H00000000',
    'BorderStyle=1',
    'Outline=1.6',
    'Shadow=0',
    `Alignment=${SUBTITLE_ALIGNMENT[style.position]}`,
    `MarginV=${marginV}`,
  ].join(',');
  return `subtitles=${SUBTITLE_FILE}:charenc=UTF-8:force_style='${force}'`;
}

/** The largest covered area as it lands in an output, in percent of the output's frame. */
export interface CoverSpot {
  /** The middle of the area, from the top. */
  mid: number;
  /** The middle of the part of the area inside the frame, from the left. */
  midX: number;
  w: number;
  h: number;
  /** The colour of the band there (Sprint 111), when the area is hidden by a band. */
  color?: string;
  /** The old text there is erased rather than covered (Sprint 116): a line on it needs no box. */
  erase?: boolean;
}

/** File name of the subtitles laid on a covered area, one line at a time (ASS). */
export const SUBTITLE_COVER_FILE = 'subtitles.ass';
/**
 * About how wide a line of Arial is, in font sizes: narrow letters, capitals and wide scripts
 * counted apart, a little on the generous side so the text stays inside its area.
 */
export function lineWidth(text: string): number {
  let w = 0;
  for (const ch of text.normalize('NFD')) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x300 && code <= 0x36f) continue; // an accent on the letter before
    if (code >= 0x2e80)
      w += 1; // Chinese, Japanese, Korean
    else if (ch === ' ') w += 0.28;
    else if ("iljtfIrJ.,:;'!|()[]-".includes(ch)) w += 0.3;
    else if ('mwMW@%'.includes(ch)) w += 0.85;
    else if (ch !== ch.toLowerCase()) w += 0.68;
    else w += 0.52;
  }
  return w;
}

const assTime = (sec: number) => {
  const cs = Math.max(0, Math.round(sec * 100));
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${p2(Math.floor(cs / 6000) % 60)}:${p2(Math.floor(cs / 100) % 60)}.${p2(cs % 100)}`;
};

/**
 * Subtitles laid on a covered area of an output `width` x `height`, as an ASS file: every line is
 * centred on the area and sized on its own, as large as the chosen size allows and small enough
 * for its text to stay inside the area, but never below half the chosen size (then it runs over
 * the area's sides, still outlined).
 */
export function subtitlesOnCover(
  cues: readonly { start: number; end: number; text: string }[],
  style: SubtitleStyle,
  width: number,
  height: number,
  spot: CoverSpot,
): string {
  const units = Math.max(
    8,
    Math.round(SUBTITLE_FONT_SIZE[style.size] * Math.min(1, width / height / (16 / 9) + 0.25)),
  );
  // The size the subtitles filter gives the same style, in pixels (288 units to the height).
  const normal = (units * height) / 288;
  const boxW = (spot.w / 100) * width;
  const boxH = (spot.h / 100) * height;
  const x = Math.round((spot.midX / 100) * width);
  const y = Math.round((spot.mid / 100) * height);
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Arial,${Math.round(normal)},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,5,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = cues.map((c) => {
    // Plain text only: SRT markup is dropped, and braces and backslashes would be read as ASS codes.
    const rows = c.text
      .replace(/<\/?(?:i|b|u|font)(?:\s[^>]*)?>/gi, '')
      .replace(/[{]/g, '(')
      .replace(/[}]/g, ')')
      .replace(/\\/g, '/')
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    // Wrapped and shrunk to sit fully inside the area, which is never grown (Sprint 97).
    const laid = fitToBand(rows, boxW, boxH, normal);
    const size = laid.fs;
    const border = Math.max(1, Math.round(size * 0.09 * 10) / 10);
    return `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,{\\pos(${x},${y})\\fs${size}\\bord${border}}${laid.rows.join('\\N')}`;
  });
  return [...head, ...lines, ''].join('\n');
}

/** The part of the video to keep, in seconds, or an error message. */
export function cutRange(
  input: Pick<VideoInput, 'startSec' | 'endSec'>,
  durationSec: number,
  maxSec: number,
): { start: number; length: number } | string {
  if (input.startSec >= durationSec)
    return `Thời điểm bắt đầu (${input.startSec} giây) ở sau khi video kết thúc (${Math.floor(durationSec)} giây)`;
  const end = Math.min(input.endSec ?? durationSec, durationSec);
  const length = Math.round((end - input.startSec) * 1000) / 1000;
  if (length <= 0) return 'Đoạn cắt không có thời lượng';
  if (length > maxSec) return `Đoạn video dài hơn ${Math.round(maxSec / 60)} phút`;
  return { start: input.startSec, length };
}

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** The output size of a preset for a video of this size. */
export function outputSize(preset: VideoPreset, probe: Pick<Probe, 'width' | 'height'>) {
  const info = IMAGE_PRESET_INFO[preset];
  if (info.width && info.height) return { width: info.width, height: info.height };
  const scale = Math.min(1, ORIGINAL_MAX_SIDE / Math.max(probe.width, probe.height));
  return { width: even(probe.width * scale), height: even(probe.height * scale) };
}

const LOGO_AT: Record<VideoInput['logo']['position'], [string, string]> = {
  'top-left': ['M', 'M'],
  'top-right': ['W-w-M', 'M'],
  'bottom-left': ['M', 'H-h-M'],
  'bottom-right': ['W-w-M', 'H-h-M'],
  center: ['(W-w)/2', '(H-h)/2'],
};

/**
 * Where the largest covered area lands in an output, in percent of its frame, or null when the
 * job covers nothing or the area's middle is cut away by the output's frame.
 */
export function coverSpot(
  input: Pick<VideoInput, 'covers' | 'fit'>,
  preset: VideoPreset,
  probe: Pick<Probe, 'width' | 'height'>,
  W: number,
  H: number,
): CoverSpot | null {
  const covers = input.covers ?? [];
  if (covers.length === 0) return null;
  // The widest area, the lower of two as wide (Sprint 95/96): a line of subtitles is wide, a logo
  // or a word in the middle of the picture is not.
  const c = covers.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.y > a.y) ? b : a));
  const mid = (c.y + c.h / 2) / 100;
  if (preset === 'original') return { mid: mid * 100, midX: c.x + c.w / 2, w: c.w, h: c.h };
  const sx = W / probe.width;
  const sy = H / probe.height;
  const s = input.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  // The scaled picture is centred: cropped (cover) or padded (contain).
  const y = mid * probe.height * s + (H - probe.height * s) / 2;
  if (y < 0 || y > H) return null;
  const left = (c.x / 100) * probe.width * s + (W - probe.width * s) / 2;
  const right = left + (c.w / 100) * probe.width * s;
  const from = Math.max(0, left);
  const w = Math.max(0, Math.min(W, right) - from);
  return {
    mid: (y / H) * 100,
    midX: ((from + w / 2) / W) * 100,
    w: (w / W) * 100,
    h: (((c.h / 100) * probe.height * s) / H) * 100,
  };
}

/** The middle of the largest covered area in an output, in percent of its height, or null. */
export function coverMidPct(
  input: Pick<VideoInput, 'covers' | 'fit'>,
  preset: VideoPreset,
  probe: Pick<Probe, 'width' | 'height'>,
  W: number,
  H: number,
): number | null {
  return coverSpot(input, preset, probe, W, H)?.mid ?? null;
}

/**
 * The colour of the picture just around an area (percent of the frame), as #rrggbb: the middle
 * value of each channel over a ring around the area in every frame, or in its frames `first` to
 * `last` when it says (a line of text, Sprint 111). `frames` holds `count` raw RGB frames of
 * `size`. Null when the area leaves no room around it.
 */
export function surroundColor(
  frames: Buffer,
  size: { width: number; height: number },
  count: number,
  area: { x: number; y: number; w: number; h: number; first?: number; last?: number },
): string | null {
  const { width: W, height: H } = size;
  const x0 = Math.max(0, Math.floor((area.x / 100) * W));
  const y0 = Math.max(0, Math.floor((area.y / 100) * H));
  const x1 = Math.min(W, Math.ceil(((area.x + area.w) / 100) * W));
  const y1 = Math.min(H, Math.ceil(((area.y + area.h) / 100) * H));
  const t = Math.max(2, Math.round((y1 - y0) * 0.4));
  const ox0 = Math.max(0, x0 - t);
  const oy0 = Math.max(0, y0 - t);
  const ox1 = Math.min(W, x1 + t);
  const oy1 = Math.min(H, y1 + t);
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  const from = Math.max(0, Math.min(count - 1, area.first ?? 0));
  const to = Math.max(from, Math.min(count - 1, area.last ?? count - 1));
  for (let f = from; f <= to; f++) {
    const base = f * W * H * 3;
    for (let y = oy0; y < oy1; y++) {
      const inRows = y >= y0 && y < y1;
      for (let x = ox0; x < ox1; x++) {
        if (inRows && x >= x0 && x < x1) {
          x = x1 - 1;
          continue;
        }
        const i = base + (y * W + x) * 3;
        hist[0]![frames[i]!]!++;
        hist[1]![frames[i + 1]!]!++;
        hist[2]![frames[i + 2]!]!++;
        n++;
      }
    }
  }
  if (n === 0) return null;
  const median = (h: Uint32Array) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += h[v]!;
      if (seen * 2 >= n) return v;
    }
    return 255;
  };
  return `#${hist.map((h) => median(h).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * How varied the picture around an area is while its text shows (Sprint 102): the median, over
 * the frames from `first` to `last`, of the spread (standard deviation) of the brightness on the
 * ring around the area that `surroundColor` reads. Null when the area leaves no room around it.
 */
export function surroundBusy(
  frames: Buffer,
  size: { width: number; height: number },
  count: number,
  area: { x: number; y: number; w: number; h: number; first?: number; last?: number },
): number | null {
  const { width: W, height: H } = size;
  const x0 = Math.max(0, Math.floor((area.x / 100) * W));
  const y0 = Math.max(0, Math.floor((area.y / 100) * H));
  const x1 = Math.min(W, Math.ceil(((area.x + area.w) / 100) * W));
  const y1 = Math.min(H, Math.ceil(((area.y + area.h) / 100) * H));
  const t = Math.max(2, Math.round((y1 - y0) * 0.4));
  const ox0 = Math.max(0, x0 - t);
  const oy0 = Math.max(0, y0 - t);
  const ox1 = Math.min(W, x1 + t);
  const oy1 = Math.min(H, y1 + t);
  const from = Math.max(0, Math.min(count - 1, area.first ?? 0));
  const to = Math.max(from, Math.min(count - 1, area.last ?? count - 1));
  const spreads: number[] = [];
  for (let f = from; f <= to; f++) {
    const base = f * W * H * 3;
    let n = 0;
    let sum = 0;
    let sq = 0;
    for (let y = oy0; y < oy1; y++) {
      const inRows = y >= y0 && y < y1;
      for (let x = ox0; x < ox1; x++) {
        if (inRows && x >= x0 && x < x1) {
          x = x1 - 1;
          continue;
        }
        const i = base + (y * W + x) * 3;
        const l = 0.299 * frames[i]! + 0.587 * frames[i + 1]! + 0.114 * frames[i + 2]!;
        sum += l;
        sq += l * l;
        n++;
      }
    }
    if (n > 0) spreads.push(Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)));
  }
  if (spreads.length === 0) return null;
  spreads.sort((a, b) => a - b);
  return Math.round(spreads[Math.floor(spreads.length / 2)]! * 10) / 10;
}

/** The size of the frames a text search looks at: at most `maxSide`, both sides multiples of 32. */
export function textFrameSize(probe: Pick<Probe, 'width' | 'height'>, maxSide: number) {
  const s = maxSide / Math.max(probe.width, probe.height);
  const fit = (n: number) => Math.max(32, Math.min(maxSide, Math.round((n * s) / 32) * 32));
  return { width: fit(probe.width), height: fit(probe.height) };
}

/** FFmpeg arguments that write `count` frames spread over the video as raw RGB to stdout, from the first. */
export function textFrameArgs(
  source: string,
  size: { width: number; height: number },
  durationSec: number,
  count: number,
): string[] {
  // The first frame of each equal part, so the very first frame of the video too (the picture a
  // player shows before it plays, where a title may flash for a tenth of a second; Sprint 101).
  // Before, FFmpeg's fps filter kept the last frame of each part and missed such a title.
  const step = Math.max(durationSec, 0.1) / count;
  return [
    '-hide_banner',
    '-nostdin',
    '-v',
    'error',
    '-i',
    source,
    '-an',
    '-vf',
    `select='isnan(prev_selected_t)+gt(floor(t/${step.toFixed(6)}),floor(prev_selected_t/${step.toFixed(6)}))',scale=${size.width}:${size.height}`,
    '-fps_mode',
    'passthrough',
    '-frames:v',
    String(count),
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ];
}

// ------------------------------------------------------------------ cutting silence (Sprint 57)

/** A stretch of the video, in seconds from the start of the cut. */
export interface Part {
  start: number;
  end: number;
}

/** A voice laid over the video: its file, and the volume of the original sound under it (null: replaced). */
export interface VoiceOver {
  file: string;
  originalVolume: number | null;
}

/** The sound of an output with a voice laid over input 0, before anything is cut from it. */
function voiceSound(
  voiceIdx: number,
  originalVolume: number | null,
  /** The voice under another label than its input (when it is also the key that lowers the music). */
  from = `${voiceIdx}:a`,
): { graph: string[]; last: string } {
  if (originalVolume === null) return { graph: [], last: `[${from}]apad` };
  return {
    graph: [`[0:a]volume=${originalVolume}[orig]`, `[${from}]apad[voice]`],
    last: '[orig][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0',
  };
}

/**
 * FFmpeg arguments that report the silent stretches of the cut on stderr. With a voice laid over
 * the video, the silences are those of the sound the output will have: the voice, alone or over
 * the original sound.
 */
export function silenceArgs(
  source: string,
  cut: { start: number; length: number },
  noiseDb: number,
  minSec: number,
  voice?: VoiceOver | null,
): string[] {
  const head = [
    '-hide_banner',
    '-nostdin',
    '-ss',
    String(cut.start),
    '-t',
    String(cut.length),
    '-i',
    source,
  ];
  const detect = `silencedetect=noise=${noiseDb}dB:d=${minSec}`;
  if (!voice) return [...head, '-vn', '-af', detect, '-f', 'null', '-'];
  const sound = voiceSound(1, voice.originalVolume);
  return [
    ...head,
    '-i',
    voice.file,
    '-filter_complex',
    [...sound.graph, `${sound.last},atrim=0:${cut.length},${detect}[heard]`].join(';'),
    '-map',
    '[heard]',
    '-f',
    'null',
    '-',
  ];
}

/** The silent stretches FFmpeg's silencedetect reported; one still open at the end runs to `length`. */
export function parseSilence(log: string, length: number): Part[] {
  const out: Part[] = [];
  let open: number | null = null;
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const t = Math.max(0, Math.min(length, Number(m[2])));
    if (m[1] === 'start') open = t;
    else if (open !== null) {
      if (t > open) out.push({ start: open, end: t });
      open = null;
    }
  }
  if (open !== null && length > open) out.push({ start: open, end: length });
  return out;
}

/**
 * The silences of a video with a voice laid over its own sound. Between the voice's first and last
 * sound, a gap in the voice is a silence whatever the original sound does under it: that is where
 * nothing is read. Before the voice starts and after it ends, only what is silent in the mix counts,
 * so a short voice-over does not take away the rest of the video.
 */
export function voiceSilences(
  voice: readonly Part[],
  mixed: readonly Part[],
  length: number,
): Part[] {
  const out: Part[] = [];
  for (const v of voice) {
    if (v.start > 0.01 && v.end < length - 0.01) {
      out.push({ start: v.start, end: v.end });
      continue;
    }
    for (const m of mixed) {
      const start = Math.max(v.start, m.start);
      const end = Math.min(v.end, m.end);
      if (end > start) out.push({ start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * The parts of the cut to keep once its silences are taken out, or null when nothing is worth
 * cutting. `keepSec` of every silence stays on each side; when there are more parts than
 * `maxParts`, the shortest silences are left in.
 */
export function partsToKeep(
  silences: readonly Part[],
  length: number,
  keepSec: number,
  maxParts: number,
): Part[] | null {
  let gaps = silences
    .map((s) => ({
      // Silence at the very start or end of the video goes whole.
      start: s.start <= 0.01 ? 0 : s.start + keepSec,
      end: s.end >= length - 0.01 ? length : s.end - keepSec,
    }))
    .filter((g) => g.end - g.start >= 0.2);
  if (gaps.length > maxParts - 1)
    gaps = [...gaps]
      .sort((a, b) => b.end - b.start - (a.end - a.start))
      .slice(0, maxParts - 1)
      .sort((a, b) => a.start - b.start);
  if (gaps.length === 0) return null;
  const parts: Part[] = [];
  let at = 0;
  for (const g of gaps) {
    if (g.start > at) parts.push({ start: at, end: g.start });
    at = Math.max(at, g.end);
  }
  if (length > at) parts.push({ start: at, end: length });
  const kept = parts.reduce((n, p) => n + p.end - p.start, 0);
  // A video that is silent almost throughout is left as it is.
  return kept < 0.5 ? null : parts;
}

/** Seconds of video the parts hold. */
export const partsLength = (parts: readonly Part[]) =>
  Math.round(parts.reduce((n, p) => n + p.end - p.start, 0) * 1000) / 1000;

/** Where a moment of the cut lands once only the parts are kept. */
export function throughParts(t: number, parts: readonly Part[]): number {
  let at = 0;
  for (const p of parts) {
    if (t <= p.start) break;
    at += Math.min(t, p.end) - p.start;
  }
  return at;
}

/** Subtitle lines moved to the times of what is kept; a line that fell in a silence is dropped. */
export function cuesThroughParts<T extends { start: number; end: number }>(
  cues: readonly T[],
  parts: readonly Part[],
): T[] {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return cues
    .map((c) => ({
      ...c,
      start: r(throughParts(c.start, parts)),
      end: r(throughParts(c.end, parts)),
    }))
    .filter((c) => c.end - c.start >= 0.1);
}

/**
 * Runs an FFmpeg command that reports on stderr and returns the lines holding `match` (by default
 * what silencedetect writes about silences).
 */
export function detectSilence(
  bin: string,
  args: string[],
  opts: { signal: AbortSignal; timeoutMs: number; match?: string },
): Promise<string> {
  const match = opts.match ?? 'silence_';
  return new Promise((resolve, reject) => {
    if (opts.signal.aborted) return reject(new Error('Đã dừng'));
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let found = '';
    let rest = '';
    let last = '';
    let why: string | null = null;
    const stop = (reason: string) => {
      why ??= reason;
      child.kill('SIGKILL');
    };
    const onAbort = () => stop('Đã dừng');
    const timer = setTimeout(() => stop('FFmpeg chạy quá thời gian'), opts.timeoutMs);
    opts.signal.addEventListener('abort', onAbort, { once: true });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      const lines = (rest + c).split(/[\r\n]/);
      rest = lines.pop() ?? '';
      for (const l of lines) {
        if (l.includes(match)) found += `${l}\n`;
        else if (l.trim()) last = l;
      }
    });
    const done = () => {
      clearTimeout(timer);
      opts.signal.removeEventListener('abort', onAbort);
    };
    child.on('error', (e) => {
      done();
      reject(e);
    });
    child.on('close', (code) => {
      done();
      if (why) return reject(new Error(why));
      if (code !== 0) return reject(new Error(`FFmpeg lỗi: ${last.slice(0, 300)}`));
      resolve(rest.includes(match) ? `${found}${rest}\n` : found);
    });
  });
}

// ------------------------------------------------------------------ scenes (Sprint 58)

/** What marks a line of FFmpeg's showinfo filter: one line for every frame that starts a scene. */
export const SCENE_MARK = 'pts_time:';

/**
 * FFmpeg arguments that report, on stderr, every frame whose picture differs from the one before
 * by more than `threshold` (0–1). The picture is made small first: it is only compared.
 */
export function sceneArgs(source: string, threshold: number): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-i',
    source,
    '-an',
    '-vf',
    `scale=320:-2,select='gt(scene,${threshold})',showinfo`,
    '-f',
    'null',
    '-',
  ];
}

/** The moments (seconds) of the frames showinfo reported, in order. */
export function parseSceneCuts(log: string): number[] {
  const out: number[] = [];
  for (const m of log.matchAll(/pts_time:\s*(-?[\d.]+)/g)) {
    const t = Number(m[1]);
    if (Number.isFinite(t) && t > 0) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/** How the sheet of scene pictures is laid out: each picture keeps the video's shape. */
export function sceneSheet(
  probe: Pick<Probe, 'width' | 'height'>,
  count: number,
  cols: number,
  cellSide: number,
): { cols: number; rows: number; cellW: number; cellH: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const wide = probe.width >= probe.height;
  const c = Math.max(1, Math.min(cols, count));
  return {
    cols: c,
    rows: Math.max(1, Math.ceil(count / c)),
    cellW: wide ? cellSide : Math.min(cellSide, even((cellSide * probe.width) / probe.height)),
    cellH: wide ? Math.min(cellSide, even((cellSide * probe.height) / probe.width)) : cellSide,
  };
}

/** FFmpeg arguments that save the frame at `atSec` as a JPEG of exactly the cell's size. */
export function scenePictureArgs(
  source: string,
  atSec: number,
  cell: { cellW: number; cellH: number },
  out: string,
): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-v',
    'error',
    '-ss',
    String(Math.round(Math.max(0, atSec) * 1000) / 1000),
    '-i',
    source,
    '-an',
    '-frames:v',
    '1',
    '-vf',
    `scale=${cell.cellW}:${cell.cellH},setsar=1`,
    '-q:v',
    '4',
    '-map_metadata',
    '-1',
    out,
  ];
}

/** FFmpeg arguments that lay pictures named by `pattern` (numbered from 0) on one sheet. */
export function sceneSheetArgs(
  pattern: string,
  sheet: { cols: number; rows: number },
  out: string,
): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-v',
    'error',
    '-framerate',
    '1',
    '-start_number',
    '0',
    '-i',
    pattern,
    '-vf',
    `tile=${sheet.cols}x${sheet.rows}`,
    '-frames:v',
    '1',
    '-q:v',
    '4',
    '-map_metadata',
    '-1',
    out,
  ];
}

/** What the first pass of vid.stab writes, in FFmpeg's working folder. */
export const STABILIZE_FILE = 'stabilize.trf';
// optzoom zooms in just enough that the moved picture leaves no empty edge. vid.stab stops the
// whole program on a picture format it does not know (a colour filter after it can ask for RGB),
// so the format is fixed on both sides of it.
const STABILIZE_FILTER = `format=yuv420p,vidstabtransform=input=${STABILIZE_FILE}:smoothing=15:optzoom=1:interpol=bicubic,format=yuv420p`;
/** The looks of VIDEO_COLORS as FFmpeg filters known to every FFmpeg of the last years. */
const COLOR_FILTER: Record<Exclude<VideoColor, 'none'>, string> = {
  vivid: 'eq=contrast=1.06:saturation=1.25',
  warm: 'colorbalance=rs=0.06:rm=0.06:rh=0.03:bs=-0.06:bm=-0.06:bh=-0.03',
  cool: 'colorbalance=rs=-0.06:rm=-0.06:rh=-0.03:bs=0.06:bm=0.06:bh=0.03',
  bright: 'eq=brightness=0.05:gamma=1.12',
  mono: 'hue=s=0',
};

let steadies: Promise<boolean> | undefined;
/**
 * Can this machine's FFmpeg steady a picture? Only a build with vid.stab (libvidstab) can; FFmpeg's
 * own deshake filter was tried and left most of the shake in, so it is not offered instead.
 */
export function canStabilize(ffmpeg: string): Promise<boolean> {
  steadies ??= run(ffmpeg, ['-hide_banner', '-filters'], 10_000)
    .then((out) => /\bvidstabdetect\b/.test(out) && /\bvidstabtransform\b/.test(out))
    .catch(() => false);
  return steadies;
}

/**
 * The first pass of vid.stab: measures how the picture of the cut shakes and writes it to
 * STABILIZE_FILE in FFmpeg's working folder. The second pass (in videoArgs) reads the same frames.
 */
export function stabilizeDetectArgs(
  source: string,
  cut: { start: number; length: number },
): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-v',
    'error',
    '-ss',
    String(cut.start),
    '-t',
    String(cut.length),
    '-i',
    source,
    '-an',
    '-vf',
    `format=yuv420p,vidstabdetect=shakiness=5:accuracy=15:result=${STABILIZE_FILE}`,
    '-f',
    'null',
    '-progress',
    'pipe:1',
    '-',
  ];
}

export interface VideoPlan {
  args: string[];
  width: number;
  height: number;
  durationSec: number;
}

// ------------------------------------------------------------------------------ smart reframe

/**
 * Smart reframe (Sprint 68, skill vid.smart_reframe): when a video is cropped to fill a frame of
 * another shape, the crop follows the subject instead of staying in the middle. The subject is
 * found without any AI model, from small grey frames: where the picture moves, and, in a still
 * picture, where it has the most detail. The frame then moves like a calm camera: it stays put
 * until the subject has clearly left its middle, then glides there.
 */
export const REFRAME = {
  /** The size of the frames looked at, whatever the shape of the video. */
  width: 64,
  height: 36,
  fps: 4,
  maxFrames: 4000,
  /** A change smaller than this between two frames is noise of the compression, not movement. */
  noise: 8,
  /** Mean change between two frames above which the video has cut to another shot. */
  cutLevel: 40,
  /** Movement is gathered over this long on each side of a frame. */
  poolSec: 0.75,
  /** How much detail counts beside movement. */
  detail: 0.03,
  /** The frame stays until the subject is this far (of the room to move) from where it looks. */
  dead: 0.15,
  /** How long the frame takes to glide to a new place. */
  moveSec: 0.8,
  /** More moves than this make the FFmpeg command too long; the frame is then made calmer. */
  maxMoves: 120,
} as const;

/** How many frames a second are looked at: fewer for a long video. */
export function reframeFps(lengthSec: number): number {
  return Math.min(REFRAME.fps, Math.max(0.25, REFRAME.maxFrames / Math.max(lengthSec, 1)));
}

/** FFmpeg arguments that write the cut as small grey frames to stdout. */
export function reframeFrameArgs(
  source: string,
  cut: { start: number; length: number },
  fps: number,
): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-v',
    'error',
    '-ss',
    String(cut.start),
    '-t',
    String(cut.length),
    '-i',
    source,
    '-an',
    '-vf',
    `fps=${fps.toFixed(4)},scale=${REFRAME.width}:${REFRAME.height}:flags=area,format=gray`,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    'pipe:1',
  ];
}

/** What the frames say about the subject: for every frame, how much each cell matters. */
export interface ReframeScan {
  fps: number;
  /** One map of REFRAME.width × REFRAME.height weights per frame. */
  maps: Float32Array[];
  /** Frames at which the video cuts to another shot. */
  cuts: boolean[];
}

/** Reads the grey frames: movement (pooled over time, within a shot) plus detail. */
export function scanReframe(frames: Buffer, fps: number): ReframeScan {
  const W = REFRAME.width;
  const H = REFRAME.height;
  const size = W * H;
  const n = Math.floor(frames.length / size);
  const motion: Float32Array[] = [];
  const detail: Float32Array[] = [];
  const cuts: boolean[] = [];
  for (let k = 0; k < n; k++) {
    const cur = frames.subarray(k * size, (k + 1) * size);
    const m = new Float32Array(size);
    const d = new Float32Array(size);
    let changed = 0;
    if (k > 0) {
      const prev = frames.subarray((k - 1) * size, k * size);
      for (let i = 0; i < size; i++) {
        const diff = Math.abs(cur[i]! - prev[i]!);
        changed += diff;
        m[i] = Math.max(0, diff - REFRAME.noise);
      }
    }
    const cut = k > 0 && changed / size > REFRAME.cutLevel;
    if (cut) m.fill(0);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const dx = x + 1 < W ? Math.abs(cur[i]! - cur[i + 1]!) : 0;
        const dy = y + 1 < H ? Math.abs(cur[i]! - cur[i + W]!) : 0;
        d[i] = dx + dy;
      }
    motion.push(m);
    detail.push(d);
    cuts.push(cut);
  }
  const pool = Math.max(1, Math.round(REFRAME.poolSec * fps));
  const maps: Float32Array[] = [];
  for (let k = 0; k < n; k++) {
    const map = new Float32Array(size);
    // Only frames of the same shot are gathered (the first frame of a shot holds no movement).
    let from = k;
    while (from > 0 && k - from < pool && !cuts[from]) from--;
    let to = k;
    while (to + 1 < n && to - k < pool && !cuts[to + 1]) to++;
    for (let j = from; j <= to; j++) {
      const m = motion[j]!;
      for (let i = 0; i < size; i++) map[i] = map[i]! + m[i]!;
    }
    const d = detail[k]!;
    const count = to - from + 1;
    for (let i = 0; i < size; i++) map[i] = map[i]! / count + REFRAME.detail * d[i]!;
    maps.push(map);
  }
  return { fps, maps, cuts };
}

/** A place of the frame at a time of the cut: 0 is the left (or top) end, 1 the right (or bottom). */
export interface ReframePoint {
  t: number;
  at: number;
}

/**
 * Where a frame that shows `shown` (0–1) of the picture along one axis should be over time: the
 * place that holds the most of what matters, followed calmly. Between two points the frame glides
 * in a straight line; before the first and after the last it stays.
 */
export function reframePath(
  scan: ReframeScan,
  axis: 'x' | 'y',
  shown: number,
  dead: number = REFRAME.dead,
): ReframePoint[] {
  const W = REFRAME.width;
  const H = REFRAME.height;
  const len = axis === 'x' ? W : H;
  const win = Math.max(1, Math.min(len, Math.round(len * shown)));
  const room = len - win;
  if (room <= 0 || scan.maps.length === 0) return [{ t: 0, at: 0.5 }];
  const wanted = scan.maps.map((map) => {
    const line = new Float64Array(len);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) line[axis === 'x' ? x : y]! += map[y * W + x]!;
    let sum = 0;
    for (let i = 0; i < win; i++) sum += line[i]!;
    let best = -1;
    let bestAt = room / 2;
    for (let s = 0; s <= room; s++) {
      if (s > 0) sum += line[s + win - 1]! - line[s - 1]!;
      // Of two places as good as each other, the one nearer the middle wins.
      const score = sum * (1 - 0.1 * Math.abs(s / room - 0.5));
      if (score > best + 1e-9) {
        best = score;
        bestAt = s;
      }
    }
    if (best <= 0) return 0.5;
    // The frame is then put with what it holds in its middle, as far as the picture allows.
    let weight = 0;
    let moment = 0;
    for (let i = bestAt; i < bestAt + win; i++) {
      weight += line[i]!;
      moment += line[i]! * (i + 0.5);
    }
    const middle = weight > 0 ? moment / weight : bestAt + win / 2;
    return Math.min(room, Math.max(0, middle - win / 2)) / room;
  });
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const points: ReframePoint[] = [{ t: 0, at: round(wanted[0]!) }];
  let at = wanted[0]!;
  let busyUntil = 0;
  for (let k = 1; k < wanted.length; k++) {
    const t = k / scan.fps;
    if (scan.cuts[k]) {
      // Another shot: the frame is there at once.
      points.push({ t: round(t - 0.001), at: round(at) }, { t: round(t), at: round(wanted[k]!) });
      at = wanted[k]!;
      busyUntil = t;
    } else if (t >= busyUntil && Math.abs(wanted[k]! - at) > dead) {
      // It glides to where the subject will be when it gets there (within the same shot).
      let ahead = k;
      const last = Math.min(wanted.length - 1, k + Math.round(REFRAME.moveSec * scan.fps));
      while (ahead < last && !scan.cuts[ahead + 1]) ahead++;
      points.push(
        { t: round(t), at: round(at) },
        { t: round(t + REFRAME.moveSec), at: round(wanted[ahead]!) },
      );
      at = wanted[ahead]!;
      busyUntil = t + REFRAME.moveSec;
    }
  }
  if (points.length / 2 > REFRAME.maxMoves && dead < 0.9)
    return reframePath(scan, axis, shown, dead + 0.1);
  return points;
}

/** The path as it is once only `parts` of the cut are kept, laid end to end. */
export function reframeThroughParts(
  path: readonly ReframePoint[],
  parts: readonly Part[],
): ReframePoint[] {
  const at = (t: number) => {
    let i = 0;
    while (i + 1 < path.length && path[i + 1]!.t <= t) i++;
    const a = path[i]!;
    const b = path[i + 1];
    if (!b || t <= a.t) return a.at;
    return a.at + ((b.at - a.at) * (t - a.t)) / Math.max(b.t - a.t, 1e-6);
  };
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const out: ReframePoint[] = [];
  let offset = 0;
  for (const p of parts) {
    out.push({ t: round(offset), at: round(at(p.start)) });
    for (const q of path)
      if (q.t > p.start && q.t < p.end) out.push({ t: round(offset + q.t - p.start), at: q.at });
    offset += p.end - p.start;
    out.push({ t: round(offset - 0.001), at: round(at(p.end)) });
  }
  return out;
}

/** The path as an FFmpeg expression of `t` giving 0–1: the first place plus every glide so far. */
export function reframeExpr(path: readonly ReframePoint[]): string {
  const terms = [String(path[0]?.at ?? 0.5)];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const by = Math.round((b.at - a.at) * 1000) / 1000;
    if (by === 0) continue;
    const dur = Math.max(0.001, Math.round((b.t - a.t) * 1000) / 1000);
    terms.push(`${by < 0 ? '-' : '+'}${Math.abs(by)}*clip((t-${a.t})/${dur},0,1)`);
  }
  return terms.join('');
}

/**
 * How much of the source picture a frame of this size shows along each axis when the picture is
 * cropped to fill it; null when the shapes are (nearly) the same and there is nowhere to move.
 */
export function reframeShown(
  probe: Pick<Probe, 'width' | 'height'>,
  frame: { width: number; height: number },
): { axis: 'x' | 'y'; shown: number } | null {
  const src = probe.width / probe.height;
  const out = frame.width / frame.height;
  if (Math.abs(src / out - 1) < 0.02) return null;
  return src > out ? { axis: 'x', shown: out / src } : { axis: 'y', shown: src / out };
}

/**
 * How far a band over one line of old text reaches past the box the search gives it, in parts of
 * the line's height on each side (Sprint 111): the box holds the letters closely, and their
 * outline, shadow or underline reach a little further (measured on the owner's videos).
 */
export const BAND_GROW = 0.15;
/**
 * The tallest band laid over lines of text, in percent of the frame's height (Sprint 111): two
 * lines of a big title with their margins. Bands are not joined past it, and a taller one is left
 * out: on the owner's third video one band hid most of the picture.
 */
export const BAND_MAX_H = 20;
/**
 * A band this close to an edge of the frame, in percent, reaches the edge (Sprint 114): on the
 * owner's video the first letter of a logo at the very edge was missed, and a sliver of picture
 * between a band and the edge looks like a mistake anyway.
 */
export const BAND_EDGE_SNAP = 3;
/**
 * A logo in a corner is taller than lines of text (Sprint 114, the owner's video: a logo of a mark
 * and a name, 25% of the height with its margins): a band in a corner, touching two edges, is kept
 * up to this tall and this wide, in percent of the frame.
 */
export const BAND_CORNER_MAX_H = 30;
export const BAND_CORNER_MAX_W = 50;

/** A band touching two edges of the frame that meet: over a logo. */
export const cornerBand = (b: Pick<VideoCover, 'x' | 'y' | 'w' | 'h'>) =>
  (b.x <= 0 || b.x + b.w >= 100) && (b.y <= 0 || b.y + b.h >= 100);
/** A band left out as too large to be over text (it would hide the picture). */
const tooLarge = (b: VideoCover) =>
  b.h > BAND_MAX_H && !(cornerBand(b) && b.h <= BAND_CORNER_MAX_H && b.w <= BAND_CORNER_MAX_W);

/** The band laid over one line of old text (Sprint 111): its box grown by `BAND_GROW`, inside the frame. */
export function bandOfLine(p: CoverPiece, color: string): VideoCover {
  const m = Math.max(0.3, p.h * BAND_GROW);
  const snap = (lo: number, hi: number) => [
    lo < BAND_EDGE_SNAP ? 0 : lo,
    hi > 100 - BAND_EDGE_SNAP ? 100 : hi,
  ];
  const [x, right] = snap(Math.max(0, p.x - m * 0.5), Math.min(100, p.x + p.w + m * 0.5)) as [
    number,
    number,
  ];
  const [y, bottom] = snap(Math.max(0, p.y - m), Math.min(100, p.y + p.h + m)) as [number, number];
  const r1 = (n: number) => Math.round(n * 100) / 100;
  return {
    x: r1(x),
    y: r1(y),
    w: r1(right - x),
    h: r1(bottom - y),
    mode: 'color',
    color: p.color ?? color,
    ...(p.fromSec !== undefined ? { fromSec: p.fromSec } : {}),
    ...(p.toSec !== undefined ? { toSec: p.toSec } : {}),
  };
}

/**
 * Bands of lines that show at the same time next to each other, joined (Sprint 111): two lines of
 * a title, or one subtitle line and the next in the same place, get one band in one colour (that
 * of the larger) for as long as either shows, rather than a patchwork of bands that jumps.
 */
export function mergeBands(bands: readonly VideoCover[]): VideoCover[] {
  // A band taller than lines of text get is not over a line (the search took part of the picture
  // for text): it would hide the picture, so it is left out (Sprint 111, owner's video 3).
  // A logo in a corner is kept (Sprint 114).
  bands = bands.filter((b) => !tooLarge(b));
  const from = (b: VideoCover) => b.fromSec ?? 0;
  const to = (b: VideoCover) => b.toSec ?? Infinity;
  const near = (a: VideoCover, b: VideoCover) => {
    const gap = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
    const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    return (
      Math.min(to(a), to(b)) > Math.max(from(a), from(b)) &&
      gap <= 0.5 * Math.min(a.h, b.h) &&
      across > 0 &&
      Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) <= BAND_MAX_H
    );
  };
  const out = bands.map((b) => ({ ...b }));
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < out.length && !joined; i++)
      for (let j = i + 1; j < out.length && !joined; j++) {
        const a = out[i]!;
        const b = out[j]!;
        if (!near(a, b)) continue;
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const start = Math.min(from(a), from(b));
        const end = Math.max(to(a), to(b));
        out[i] = {
          x,
          y,
          w: Math.max(a.x + a.w, b.x + b.w) - x,
          h: Math.max(a.y + a.h, b.y + b.h) - y,
          mode: a.mode === 'erase' && b.mode === 'erase' ? 'erase' : 'color',
          color: a.w * a.h >= b.w * b.h ? a.color : b.color,
          ...(start > 0 ? { fromSec: start } : {}),
          ...(end < Infinity ? { toSec: end } : {}),
        };
        out.splice(j, 1);
        joined = true;
      }
  }
  return out;
}

/**
 * Filters that hide areas of the source picture (Sprint 54): each area in percent of the frame as
 * shown, blurred (cropped, box-blurred, laid back) or filled with a colour. Returns the graph
 * lines and the label of the covered picture, or none when there is nothing to cover.
 */
export function coverFilters(
  covers: readonly VideoCover[],
  srcW: number,
  srcH: number,
  /** The picture to cover: the video itself, or what an earlier filter made of it. */
  from = '0:v',
  /** Sets the labels of one picture apart from another's in the same graph. */
  prefix = '',
  /** The second of the source video the picture starts at, for areas with times (Sprint 96). */
  shift = 0,
): { graph: string[]; label: string } | null {
  const even = (n: number) => Math.max(0, Math.floor(n / 2) * 2);
  const graph: string[] = [];
  // An area with times is covered while its text shows only; one whose text never shows in
  // this picture is left out.
  // An erased area with pieces (Sprint 104) is erased piece by piece: each line where and while
  // it shows, so a short line leaves a small patch and nothing is patched between lines.
  // A band with pieces (Sprint 111) is laid line by line too, in the colour around each line: a
  // band of the whole area in one colour hid the picture where no text was, and missed text taller
  // than the area.
  const tight = new Set<VideoCover>();
  const lineBands = mergeBands(
    covers.flatMap((c) =>
      c.mode === 'color' && c.pieces?.length ? c.pieces.map((p) => bandOfLine(p, c.color)) : [],
    ),
  );
  const shown = [
    ...covers.flatMap((c): VideoCover[] =>
      c.mode === 'color' && c.pieces?.length
        ? []
        : c.mode === 'erase' && c.pieces?.length
          ? c.pieces.map((p) => {
              const piece: VideoCover = { ...p, mode: 'erase', color: c.color };
              tight.add(piece);
              return piece;
            })
          : [c],
    ),
    ...lineBands,
  ]
    .map((c) => {
      if (c.fromSec === undefined && c.toSec === undefined) return { c, enable: '' };
      const a = Math.max(0, (c.fromSec ?? 0) - shift);
      const b = c.toSec === undefined ? null : c.toSec - shift;
      if (b !== null && b <= 0) return null;
      return {
        c,
        enable:
          b === null
            ? `:enable='gte(t,${a.toFixed(3)})'`
            : `:enable='between(t,${a.toFixed(3)},${b.toFixed(3)})'`,
      };
    })
    .filter((x): x is { c: VideoCover; enable: string } => x !== null)
    // Bands and blurs first, erasing last (Sprint 102): an erased area is filled in from its
    // edges, which should be a band next to it rather than the old text the band hides.
    .sort((a, b) => Number(a.c.mode === 'erase') - Number(b.c.mode === 'erase'));
  if (shown.length === 0) return null;
  let label = from;
  shown.forEach(({ c, enable }, i) => {
    const x = even((srcW * c.x) / 100);
    const y = even((srcH * c.y) / 100);
    const w = Math.max(8, Math.min(srcW - x, even((srcW * c.w) / 100)));
    const h = Math.max(8, Math.min(srcH - y, even((srcH * c.h) / 100)));
    const out = `${prefix}cv${i}`;
    if (c.mode === 'erase') {
      // Sprint 102: FFmpeg's delogo fills the area in from its edges. The edges must be the
      // picture, not the outline or glow of the letters: the area grows by 0.6 of its height
      // (4 pixels at least), and stays a pixel inside the frame as delogo asks. A piece of one
      // line (Sprint 104) holds its letters closely, and grows by 0.3 of its height only: a
      // smaller patch shows less (measured on the owner's video, where 0.3 left no letters).
      const m = Math.max(4, Math.round(h * (tight.has(c) ? 0.3 : 0.6)));
      const ex = Math.max(1, x - m);
      const ey = Math.max(1, y - m);
      const ew = Math.max(4, Math.min(srcW - 1, x + w + m) - ex);
      const eh = Math.max(4, Math.min(srcH - 1, y + h + m) - ey);
      graph.push(`[${label}]delogo=x=${ex}:y=${ey}:w=${ew}:h=${eh}${enable}[${out}]`);
    } else if (c.mode === 'color')
      graph.push(
        `[${label}]drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0x${c.color.slice(1)}@1:t=fill${enable}[${out}]`,
      );
    else {
      // boxblur's radius may not pass a quarter of the area (its chroma planes are halved).
      const r = Math.max(1, Math.min(30, Math.floor(Math.min(w, h) / 4) - 1));
      const cr = Math.max(1, Math.floor(r / 2));
      graph.push(
        `[${label}]split[${prefix}cvb${i}][${prefix}cva${i}]`,
        `[${prefix}cva${i}]crop=${w}:${h}:${x}:${y},boxblur=${r}:3:${cr}:3[${prefix}cvz${i}]`,
        `[${prefix}cvb${i}][${prefix}cvz${i}]overlay=${x}:${y}${enable}[${out}]`,
      );
    }
    label = out;
  });
  return { graph, label };
}

/**
 * The FFmpeg arguments for one output: keep the cut, fit it to the preset's frame (crop to fill,
 * or fit whole on a background), optionally denoise and sharpen, place the logo, and lay the
 * voice-over over the original sound or instead of it. Metadata (such as GPS) is not copied.
 * Progress is written to stdout.
 */
export function videoArgs(o: {
  source: string;
  logo: string | null;
  voice: string | null;
  /** Music under the whole output (Sprint 87), repeated when shorter and faded out at the end. */
  music?: string | null;
  /** Print SUBTITLE_FILE (in FFmpeg's working folder) on the picture. */
  subtitles?: boolean;
  /** The subtitles are in SUBTITLE_COVER_FILE, already placed and sized on the covered area. */
  subtitlesOnCover?: boolean;
  /** Keep only these parts of the cut (its silences taken out); the output is as long as they are. */
  parts?: readonly Part[] | null;
  /** Steady the picture (Sprint 65) from STABILIZE_FILE, which the first pass left in the working folder. */
  stabilize?: boolean;
  /**
   * Where the crop is over the time of the output (Sprint 68), along the axis the frame has room
   * to move on; without it the crop stays in the middle.
   */
  reframe?: { axis: 'x' | 'y'; path: readonly ReframePoint[] } | null;
  out: string;
  preset: VideoPreset;
  probe: Probe;
  cut: { start: number; length: number };
  input: VideoInput;
}): VideoPlan {
  const { input, probe } = o;
  const { width: W, height: H } = outputSize(o.preset, probe);
  const args = ['-hide_banner', '-nostdin', '-y', '-v', 'error'];
  args.push('-ss', String(o.cut.start), '-t', String(o.cut.length), '-i', o.source);
  let next = 1;
  const logoIdx = o.logo ? next++ : -1;
  if (o.logo) args.push('-i', o.logo);
  const voiceIdx = o.voice ? next++ : -1;
  if (o.voice) args.push('-i', o.voice);
  // Jobs queued before Sprint 87 have no music.
  const music = o.music && (input.musicVolume ?? 0) > 0 ? o.music : null;
  const musicIdx = music ? next++ : -1;
  if (music) args.push('-stream_loop', '-1', '-i', music);

  const bg = `0x${input.background.slice(1)}`;
  const chain: string[] = [];
  // The look comes before the frame is fitted, so a background colour keeps its own colour.
  // Jobs queued before Sprint 65 have no colour.
  const look = (input.color ?? 'none') as VideoColor;
  if (look !== 'none') chain.push(COLOR_FILTER[look]);
  if (o.preset === 'original') chain.push(`scale=${W}:${H}`);
  else if (input.fit === 'cover')
    chain.push(
      `scale=${W}:${H}:force_original_aspect_ratio=increase`,
      o.reframe
        ? o.reframe.axis === 'x'
          ? `crop=${W}:${H}:x='(iw-ow)*(${reframeExpr(o.reframe.path)})':y=(ih-oh)/2`
          : `crop=${W}:${H}:x=(iw-ow)/2:y='(ih-oh)*(${reframeExpr(o.reframe.path)})'`
        : `crop=${W}:${H}`,
    );
  else
    chain.push(
      `scale=${W}:${H}:force_original_aspect_ratio=decrease`,
      `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${bg}`,
    );
  if (input.denoise) chain.push('hqdn3d=3:2:4:3');
  if (input.sharpen) chain.push('unsharp=5:5:0.8:5:5:0');
  chain.push('setsar=1');
  const subs = o.subtitles
    ? o.subtitlesOnCover
      ? `subtitles=${SUBTITLE_COVER_FILE}:charenc=UTF-8,`
      : `${subtitleFilter(input.subtitleStyle, W, H, coverMidPct(input, o.preset, probe, W, H))},`
    : '';

  const graph: string[] = [];
  // With silences taken out: the frames and the sound of the kept parts, laid end to end.
  const parts = o.parts?.length ? o.parts : null;
  const keep = parts
    ? parts.map((p) => `between(t,${p.start.toFixed(3)},${p.end.toFixed(3)})`).join('+')
    : '';
  const keepParts = (from: string) => {
    const fps = Math.min(60, Math.max(1, Math.round((probe.fps ?? 30) * 1000) / 1000));
    graph.push(`[${from}]fps=${fps},select='${keep}',setpts=N/(${fps}*TB)[kept]`);
  };
  const length = parts ? partsLength(parts) : o.cut.length;
  let src: string;
  if (o.stabilize) {
    // Steadying reads the frames of the cut one by one as the first pass saw them, so it comes
    // before any frame is left out. Areas are covered before it: they move with the picture, as
    // the text under them does.
    const covered = coverFilters(
      input.covers ?? [],
      probe.width,
      probe.height,
      '0:v',
      '',
      o.cut.start,
    );
    if (covered) graph.push(...covered.graph);
    graph.push(`[${covered ? covered.label : '0:v'}]${STABILIZE_FILTER}[steady]`);
    if (parts) keepParts('steady');
    src = parts ? 'kept' : 'steady';
  } else if (
    parts &&
    (input.covers ?? []).some((c) => c.fromSec !== undefined || c.toSec !== undefined)
  ) {
    // Areas with times go by the times of the cut, so they are covered before silences are
    // taken out (Sprint 96).
    const covered = coverFilters(
      input.covers ?? [],
      probe.width,
      probe.height,
      '0:v',
      '',
      o.cut.start,
    );
    if (covered) graph.push(...covered.graph);
    keepParts(covered ? covered.label : '0:v');
    src = 'kept';
  } else {
    if (parts) keepParts('0:v');
    // Jobs queued before Sprint 54 have no covers.
    const covered = coverFilters(
      input.covers ?? [],
      probe.width,
      probe.height,
      parts ? 'kept' : '0:v',
      '',
      o.cut.start,
    );
    if (covered) graph.push(...covered.graph);
    src = covered ? covered.label : parts ? 'kept' : '0:v';
  }
  if (o.logo) {
    const margin = Math.round((Math.min(W, H) * input.logo.marginPct) / 100);
    const lw = Math.max(2, Math.round((W * input.logo.sizePct) / 100));
    const lh = Math.max(2, Math.round(H * 0.4));
    graph.push(`[${src}]${chain.join(',')}[base]`);
    const opacity = input.logo.opacity < 1 ? `,colorchannelmixer=aa=${input.logo.opacity}` : '';
    graph.push(
      `[${logoIdx}:v]scale=${lw}:${lh}:force_original_aspect_ratio=decrease,format=rgba${opacity}[logo]`,
    );
    const [x, y] = LOGO_AT[input.logo.position].map((e) => e.replace(/M/g, String(margin)));
    graph.push(`[base][logo]overlay=${x}:${y}:format=auto,${subs}format=yuv420p[v]`);
  } else graph.push(`[${src}]${chain.join(',')},${subs}format=yuv420p[v]`);

  let audio: string | null = null;
  // With music, the sound made so far is `said`, and the music is mixed under it.
  const said = music ? '[said]' : '[a]';
  const duck = !!(music && o.voice && (input.duckMusic ?? true));
  if (o.voice) {
    // The voice is heard, and is also the key that lowers the music while it speaks.
    if (duck) graph.push(`[${voiceIdx}:a]asplit=2[spoken][cue]`);
    const sound = voiceSound(
      voiceIdx,
      input.voiceMix === 'mix' && probe.hasAudio ? input.originalVolume : null,
      duck ? 'spoken' : undefined,
    );
    graph.push(...sound.graph);
    // The voice is padded without end, so it is cut to the length before the parts are chosen.
    const chosen = parts ? `,aselect='${keep}',asetpts=N/SR/TB` : '';
    graph.push(
      parts || music ? `${sound.last},atrim=0:${o.cut.length}${chosen}${said}` : `${sound.last}[a]`,
    );
    if (duck) graph.push(`[cue]${ASSEMBLE_SOUND},apad,atrim=0:${o.cut.length}${chosen}[key]`);
    audio = said;
  } else if (probe.hasAudio && parts) {
    graph.push(`[0:a:0]aselect='${keep}',asetpts=N/SR/TB${said}`);
    audio = said;
  } else if (probe.hasAudio) audio = music ? '[0:a:0]' : '0:a:0';
  if (music) {
    // The music runs under the whole output, so it is laid after the silences are taken out.
    const fade = Math.min(1, length / 2);
    const laid = `[${musicIdx}:a:0]${musicSound(input.musicVolume, length)},afade=t=out:st=${Math.round((length - fade) * 1000) / 1000}:d=${fade}`;
    const under = audio ? '[music]' : '[a]';
    if (duck) graph.push(`${laid}[loud]`, `[loud][key]sidechaincompress=${ASSEMBLE_DUCK}${under}`);
    else graph.push(`${laid}${under}`);
    // A video whose own sound ends early keeps its music to the end.
    if (audio)
      graph.push(
        `${audio}${ASSEMBLE_SOUND}[spoke]`,
        `[spoke][music]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[a]`,
      );
    audio = '[a]';
  }

  args.push('-filter_complex', graph.join(';'), '-map', '[v]');
  if (audio) args.push('-map', audio, '-c:a', 'aac', '-b:a', '128k', '-ac', '2');
  else args.push('-an');
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    input.quality === 'high' ? 'slow' : 'veryfast',
    '-crf',
    input.quality === 'high' ? '18' : '23',
    '-pix_fmt',
    'yuv420p',
    '-t',
    String(length),
    '-map_metadata',
    '-1',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    o.out,
  );
  return { args, width: W, height: H, durationSec: length };
}

// ------------------------------------------------------------------------------ media.assemble

export type AssembleInput = WorkerJobInput<'media.assemble'>;
/** One part of an assembled video as FFmpeg reads it: a file, where the part starts, how long. */
export interface AssemblePart {
  file: string;
  start: number;
  length: number;
  hasAudio: boolean;
  /** Areas of this part's picture to hide (Sprint 91), with the size of that picture. */
  covers?: readonly VideoCover[];
  width?: number;
  height?: number;
  /** A picture shown still for `length` seconds (Sprint 103), not a video. */
  still?: boolean;
}

/**
 * The parts to lay end to end, from the clips asked for and what each file really holds. A clip
 * that ends past its video ends with the video. Returns a reason when a clip cannot be used.
 */
export function assembleParts(
  clips: readonly { startSec: number; endSec: number | null; covers?: readonly VideoCover[] }[],
  files: readonly {
    file: string;
    durationSec: number;
    hasAudio: boolean;
    width?: number;
    height?: number;
  }[],
  limits: { clipMinSec: number; totalMaxSec: number },
  /** Seconds each part fades into the next (0: laid end to end). */
  transitionSec = 0,
): AssemblePart[] | string {
  const parts: AssemblePart[] = [];
  for (const [i, c] of clips.entries()) {
    const f = files[i]!;
    const end = Math.min(c.endSec ?? f.durationSec, f.durationSec);
    const length = Math.round((end - c.startSec) * 1000) / 1000;
    if (length < limits.clipMinSec)
      return `Đoạn ${i + 1} bắt đầu ở giây ${c.startSec} nhưng video chỉ dài ${Math.round(f.durationSec * 10) / 10} giây`;
    // A part fades in and out, so it must be at least as long as both.
    if (transitionSec > 0 && clips.length > 1 && length < transitionSec * 2)
      return `Đoạn ${i + 1} chỉ dài ${Math.round(length * 10) / 10} giây, cần ít nhất ${transitionSec * 2} giây để làm hiệu ứng chuyển cảnh`;
    const covered = !!c.covers?.length && !!f.width && !!f.height;
    parts.push({
      file: f.file,
      start: c.startSec,
      length,
      hasAudio: f.hasAudio,
      ...(covered ? { covers: c.covers, width: f.width, height: f.height } : {}),
    });
  }
  const total = assembledLength(parts, transitionSec);
  if (total > limits.totalMaxSec)
    return `Video dựng dài ${Math.round(total)} giây, tối đa ${limits.totalMaxSec} giây`;
  return parts;
}

/**
 * The parts with a still picture before the first and one after the last (Sprint 103), or the
 * reason they cannot be laid end to end. A picture fades into its neighbour like any part.
 */
export function withStills(
  parts: readonly AssemblePart[],
  intro: { file: string; seconds: number } | null,
  outro: { file: string; seconds: number } | null,
  limits: { totalMaxSec: number },
  transitionSec = 0,
): AssemblePart[] | string {
  const still = (s: { file: string; seconds: number }): AssemblePart => ({
    file: s.file,
    start: 0,
    length: s.seconds,
    hasAudio: false,
    still: true,
  });
  const all = [...(intro ? [still(intro)] : []), ...parts, ...(outro ? [still(outro)] : [])];
  if (transitionSec > 0 && all.length > 1) {
    const short = all.findIndex((p) => !p.still && p.length < transitionSec * 2);
    if (short >= 0)
      return `Đoạn ${short + (intro ? 0 : 1)} chỉ dài ${Math.round(all[short]!.length * 10) / 10} giây, cần ít nhất ${transitionSec * 2} giây để làm hiệu ứng chuyển cảnh`;
  }
  const total = assembledLength(all, transitionSec);
  if (total > limits.totalMaxSec)
    return `Video dựng dài ${Math.round(total)} giây, tối đa ${limits.totalMaxSec} giây`;
  return all;
}

/** How long the parts are together: each fade between two parts shows both at once. */
export function assembledLength(parts: readonly { length: number }[], transitionSec = 0): number {
  const sum = parts.reduce((n, p) => n + p.length, 0);
  return Math.round((sum - Math.max(0, parts.length - 1) * transitionSec) * 1000) / 1000;
}

/** When a part of an assembled video shows, and where its largest covered area lands (if any). */
export interface PartSpot {
  from: number;
  to: number;
  spot: CoverSpot | null;
  /**
   * Each band over a line of old text in the part, where it lands in the result and when it shows
   * (Sprint 112): a line of the script sits on the band of the moment, not on the widest one.
   */
  bands?: TimedSpot[];
}
/** A band's place in the result's frame and when it shows there, in seconds of the result. */
export interface TimedSpot {
  from: number;
  to: number;
  spot: CoverSpot;
}
/** A colour #rrggbb as ASS writes it: opaque, blue first. */
export const assColour = (hex: string) =>
  `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/** A line of a part's subtitles at its time in the assembled video, with the part's area. */
export interface PlacedCue {
  from: number;
  to: number;
  text: string;
  spot: CoverSpot | null;
  /** A line of the script (Sprint 111): printed at a size that reads, not shrunk to the band. */
  caption?: boolean;
  /** For a line of the script, the bands of the part at their times (Sprint 112). */
  bands?: TimedSpot[];
}

/**
 * The subtitles of the parts as lines of the assembled video (Sprint 93): of each part's video
 * only what is said in the part, moved to where the part shows and kept inside that time (a fade
 * is shared half and half, as in `spots`).
 */
export function assembleCues(
  parts: readonly AssemblePart[],
  cues: readonly (
    readonly { start: number; end: number; text: string; caption?: boolean }[] | null
  )[],
  spots: readonly PartSpot[],
  transitionSec = 0,
): PlacedCue[] {
  const T = parts.length > 1 ? transitionSec : 0;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const out: PlacedCue[] = [];
  let start = 0;
  for (const [i, p] of parts.entries()) {
    const shown = spots[i];
    for (const c of shown ? (cues[i] ?? []) : []) {
      // The cue in the video's own time, then in the part's, then in the result's.
      const from = r3(Math.max(shown!.from, start + Math.max(0, c.start - p.start)));
      const to = r3(Math.min(shown!.to, start + Math.min(p.length, c.end - p.start)));
      if (to - from > 0.05)
        out.push({
          from,
          to,
          text: c.text,
          spot: shown!.spot,
          ...(c.caption ? { caption: true, ...(shown!.bands ? { bands: shown!.bands } : {}) } : {}),
        });
    }
    start = start + p.length - T;
  }
  return out;
}

/** A line of the script against the size of other texts (Sprint 111): long, so a little smaller. */
export const CAPTION_SIZE = 0.85;

/** Bold Arial runs a little wider than the regular letters `lineWidth` counts. */
const BOLD_WIDER = 1.1;
/**
 * Room the letters of a covered area may take (Sprint 97): rows are about 1.2 times the letter
 * size high with their outline, and a margin is left all round, so the text sits fully inside.
 */
const BAND_FILL_H = 0.7;
const BAND_FILL_W = 0.9;
/** Below this size letters cannot be drawn at all; a text that does not fit even so overruns. */
const BAND_TEXT_MIN = 8;

/** A row ending in one of these ends a phrase: a good place to break. */
const PHRASE_END = /[,.;:!?…)»"”]$/;
/**
 * Vietnamese (and English) words that start a new part of a sentence: breaking before one reads
 * almost as well as at a comma, while breaking elsewhere may split a word of two syllables
 * ("hướng dẫn").
 */
const PHRASE_START = new Set(
  (
    'và với nhưng mà thì là của để cho khi nếu vì nên rồi còn hay hoặc ở tại trong trên dưới từ đến ' +
    'đang đã sẽ vẫn cũng chỉ rất các những mỗi mọi này đó kia sau trước bằng như theo về ' +
    'and but or with for to of in on at by from when if because so that which the'
  ).split(' '),
);

/**
 * How well `rows` read (Sprint 97), lower is better: the widest row sets the letter size, so it
 * counts most; a break that ends a phrase (or comes before a word that starts one) reads better, a row of one short word left alone and
 * rows of very different widths read worse.
 */
function rowsCost(rows: readonly string[]): number {
  const widths = rows.map(lineWidth);
  const widest = Math.max(...widths);
  let cost = widest;
  rows.forEach((r, i) => {
    const next = rows[i + 1]?.split(' ')[0]?.toLowerCase();
    if (next !== undefined && !PHRASE_END.test(r))
      cost += widest * (PHRASE_START.has(next) ? 0.04 : 0.2);
    if (rows.length > 1 && !/\s/.test(r)) cost += widest * 0.15;
  });
  const narrowest = Math.min(...widths);
  return cost + (widest - narrowest) * 0.05;
}

/**
 * `words` in `n` rows, in order, broken where they read best (`rowsCost`): every way to break is
 * tried, which is quick for a subtitle line; a very long text is broken into rows of about the
 * same width instead.
 */
function wrapRows(words: readonly string[], n: number): string[] {
  if (n <= 1 || words.length <= 1) return [words.join(' ')];
  const k = Math.min(n, words.length);
  if (words.length > 40) return evenRows(words, k);
  let best: string[] = [];
  let bestCost = Infinity;
  const pick = (from: number, left: number, rows: string[]) => {
    if (left === 1) {
      const all = [...rows, words.slice(from).join(' ')];
      const c = rowsCost(all);
      if (c < bestCost) [best, bestCost] = [all, c];
      return;
    }
    for (let to = from + 1; to <= words.length - left + 1; to++)
      pick(to, left - 1, [...rows, words.slice(from, to).join(' ')]);
  };
  pick(0, k, []);
  return best;
}

/** `words` in `n` rows of about the same width, in order. */
function evenRows(words: readonly string[], n: number): string[] {
  const target = lineWidth(words.join(' ')) / n;
  const rows: string[] = [];
  let row: string[] = [];
  words.forEach((w, i) => {
    const left = words.length - i;
    const need = n - rows.length - 1;
    if (
      row.length > 0 &&
      rows.length < n - 1 &&
      (left <= need || lineWidth([...row, w].join(' ')) > target + lineWidth(w) / 2)
    ) {
      rows.push(row.join(' '));
      row = [];
    }
    row.push(w);
  });
  rows.push(row.join(' '));
  return rows;
}

/**
 * A text laid out for a covered area `boxW` x `boxH` pixels: in the rows it was written in, or
 * wrapped into up to 4 rows, whichever gives the largest letters that stay fully inside the area
 * with a margin, never larger than the usual size. The area is never grown (Sprint 97): letters
 * shrink as much as it takes to fit.
 */
export function fitToBand(
  written: readonly string[],
  boxW: number,
  boxH: number,
  size: number,
): { rows: string[]; fs: number } {
  const at = (rows: readonly string[]) => {
    const widest = Math.max(0.5, ...rows.map(lineWidth)) * BOLD_WIDER;
    return Math.min(size, (boxH * BAND_FILL_H) / rows.length, (boxW * BAND_FILL_W) / widest);
  };
  let best = { rows: [...written], fs: at(written) };
  const words = written.join(' ').split(/\s+/).filter(Boolean);
  for (const n of [1, 2, 3, 4]) {
    const rows = wrapRows(words, n);
    const fs = at(rows);
    // Fewer rows win a tie: a reader takes in one row more easily than two.
    if (fs > best.fs + 0.5) best = { rows, fs };
  }
  return { rows: best.rows, fs: Math.max(BAND_TEXT_MIN, Math.round(best.fs)) };
}

/**
 * The areas of a part that a new line can sit on (Sprint 111): a band laid line by line counts
 * as the bands of the lines that show while the part does, for half a second at least (so the new
 * line sits where old text really is in this part, not where it was elsewhere in the video).
 * Other areas count as they are.
 */
export function partBands(p: Pick<AssemblePart, 'covers' | 'start' | 'length'>): VideoCover[] {
  const out: VideoCover[] = [];
  const lines: VideoCover[] = [];
  for (const c of p.covers ?? [])
    if (c.mode === 'color' && c.pieces?.length)
      lines.push(...c.pieces.map((piece) => bandOfLine(piece, c.color)));
    else if (c.mode === 'erase' && c.pieces?.length)
      // Erased line by line (Sprint 116): a line of the script goes where each was.
      lines.push(
        ...c.pieces.map((piece) => ({ ...bandOfLine(piece, c.color), mode: 'erase' as const })),
      );
    else out.push(c);
  const end = p.start + p.length;
  for (const b of mergeBands(lines)) {
    // A band over a logo in a corner (Sprint 114) is no place for a line of text.
    if (b.h > BAND_MAX_H) continue;
    const from = Math.max(p.start, b.fromSec ?? 0);
    const to = Math.min(end, b.toSec ?? Infinity);
    if (to - from >= Math.min(0.5, p.length / 2)) out.push(b);
  }
  return out;
}

/**
 * The time each part of an assembled video shows (a fade is shared half and half between its two
 * parts), with the place of the part's largest covered area in the result's frame.
 */
export function assembleSpots(
  parts: readonly AssemblePart[],
  fit: AssembleInput['fit'],
  width: number,
  height: number,
  transitionSec = 0,
): PartSpot[] {
  const T = parts.length > 1 ? transitionSec : 0;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  let start = 0;
  return parts.map((p, i) => {
    const from = r3(start + (i > 0 ? T / 2 : 0));
    const to = r3(start + p.length - (i < parts.length - 1 ? T / 2 : 0));
    start = start + p.length - T;
    // Any frame but `original` asks for the picture to be fitted, which is what every part gets.
    // Of several areas, the text goes on the widest (a line of subtitles is wide; a logo or a
    // price tag is not), and on the lower one of two as wide (Sprint 95).
    const shownBands = partBands(p);
    const band = shownBands.length
      ? shownBands.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.y > a.y) ? b : a))
      : null;
    const spot =
      band && p.width && p.height
        ? coverSpot(
            { covers: [band], fit },
            'story',
            { width: p.width, height: p.height },
            width,
            height,
          )
        : null;
    const bands: TimedSpot[] = [];
    if (p.width && p.height)
      for (const b of shownBands) {
        if (b.mode !== 'color' && b.mode !== 'erase') continue;
        const at = coverSpot(
          { covers: [b], fit },
          'story',
          { width: p.width, height: p.height },
          width,
          height,
        );
        const bf = r3(Math.max(from, from + (b.fromSec ?? 0) - p.start));
        const bt = r3(Math.min(to, from + (b.toSec ?? Infinity) - p.start));
        if (at && bt - bf > 0.05)
          bands.push({
            from: bf,
            to: bt,
            spot: b.mode === 'erase' ? { ...at, erase: true } : { ...at, color: b.color },
          });
      }
    // A band's colour goes with its spot (Sprint 111): a line of the script sits on a box of it.
    return {
      from,
      to,
      spot: spot && band?.mode === 'color' ? { ...spot, color: band.color } : spot,
      ...(bands.length ? { bands } : {}),
    };
  });
}

/** File name of the texts printed on an assembled video (ASS), next to FFmpeg's working folder. */
export const ASSEMBLE_TEXT_FILE = 'texts.ass';
const ASSEMBLE_TEXT_ALIGNMENT = { bottom: 2, middle: 5, top: 8 } as const;

/**
 * The texts of an assembled video `width` x `height` and `total` seconds long, as an ASS file:
 * white with a dark outline, sized to the frame's width, wrapped by libass inside the margins,
 * fading in and out. A text of the start or the end stays its seconds (the whole video at most).
 */
export function assembleTexts(
  texts: readonly AssembleInput['texts'][number][],
  width: number,
  height: number,
  total: number,
  /** For texts placed on the covered area: when each part shows, and where its area lands. */
  spots: readonly PartSpot[] = [],
  /** The subtitles of the parts, already at their times in the result (Sprint 93). */
  cues: readonly PlacedCue[] = [],
  /** The colour of the letters and of their outline, as #rrggbb (Sprint 94). */
  look: { color: string; outline: string } = { color: '#ffffff', outline: '#000000' },
  /** Where the lines of the script go (Sprint 114). */
  captionAt: AssembleCaptionPlace = 'band',
): string {
  const size = Math.round(Math.min(width, height) * 0.08);
  const side = Math.round(width * 0.06);
  const edge = Math.round(height * 0.09);
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Arial,${size},${assColour(look.color)},&H000000FF,${assColour(look.outline)},&H00000000,1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(size * 0.08))},0,2,${side},${side},${edge},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = texts.map((t) => {
    const stay = Math.min(t.seconds, total);
    const [from, to] =
      t.when === 'whole' ? [0, total] : t.when === 'start' ? [0, stay] : [total - stay, total];
    // Plain text only: braces and backslashes would be read as ASS codes.
    const text = t.text
      .replace(/[{]/g, '(')
      .replace(/[}]/g, ')')
      .replace(/\\/g, '/')
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean)
      .join('\\N');
    const fade = to - from >= 1 ? '\\fad(250,250)' : '';
    if (t.position !== 'cover')
      return `Dialogue: 0,${assTime(from)},${assTime(to)},Default,,0,0,0,,{\\an${ASSEMBLE_TEXT_ALIGNMENT[t.position]}${fade}}${text}`;
    // On the covered area (Sprint 92): one line for each part the text shows over, centred on that
    // part's area and as large as fits inside it; a part that covers nothing has it at the bottom.
    const written = text.split('\\N');
    const shown = spots
      .map((s) => ({ ...s, from: Math.max(from, s.from), to: Math.min(to, s.to) }))
      .filter((s) => s.to - s.from > 0.01);
    if (shown.length === 0) shown.push({ from, to, spot: null });
    return shown
      .map((s, i) => {
        // The text fades in and out at its own ends only, not where one part gives way to the next.
        const ends =
          to - from >= 1 ? `\\fad(${i === 0 ? 250 : 0},${i === shown.length - 1 ? 250 : 0})` : '';
        if (!s.spot)
          return `Dialogue: 0,${assTime(s.from)},${assTime(s.to)},Default,,0,0,0,,{\\an2${ends}}${text}`;
        const boxW = (s.spot.w / 100) * width;
        const boxH = (s.spot.h / 100) * height;
        const { rows, fs } = fitToBand(written, boxW, boxH, size);
        const x = Math.round((s.spot.midX / 100) * width);
        const y = Math.round((s.spot.mid / 100) * height);
        return `Dialogue: 0,${assTime(s.from)},${assTime(s.to)},Default,,0,0,0,,{\\an5\\q2\\pos(${x},${y})\\fs${fs}\\bord${Math.max(1, Math.round(fs * 0.8) / 10)}${ends}}${rows.join('\\N')}`;
      })
      .join('\n');
  });
  // The lines of the script (Sprint 112): a few words at a time, inside a box of the band.
  for (const piece of captionPieces(cues, width, height, size, captionAt)) {
    const when = `${assTime(piece.from)},${assTime(piece.to)}`;
    const text = piece.rows.join('\\N');
    if (!piece.box) {
      lines.push(`Dialogue: 0,${when},Default,,0,0,0,,{\\an2\\fs${piece.fs}}${text}`);
      continue;
    }
    const b = piece.box;
    if (b.color)
      lines.push(
        `Dialogue: 0,${when},Default,,0,0,0,,{\\an7\\pos(${b.x},${b.y})\\bord0\\shad0\\1c${assColour(b.color).replace('&H00', '&H')}&\\1a&H${(b.alpha ?? 0).toString(16).padStart(2, '0').toUpperCase()}&\\p1}m 0 0 l ${b.w} 0 ${b.w} ${b.h} 0 ${b.h}{\\p0}`,
      );
    lines.push(
      `Dialogue: 1,${when},Default,,0,0,0,,{\\an5\\q2\\pos(${b.cx},${b.cy})\\fs${piece.fs}}${text}`,
    );
  }
  // The subtitles of the parts: each line on its part's covered area and as large as fits inside
  // it, or at the bottom over a part that covers nothing.
  for (const c of cues) {
    if (c.caption) continue;
    const written = c.text
      .replace(/<\/?(?:i|b|u|font)(?:\s[^>]*)?>/gi, '')
      .replace(/[{]/g, '(')
      .replace(/[}]/g, ')')
      .replace(/\\/g, '/')
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    if (written.length === 0) continue;
    const when = `${assTime(c.from)},${assTime(c.to)}`;
    if (!c.spot) {
      lines.push(`Dialogue: 0,${when},Default,,0,0,0,,{\\an2}${written.join('\\N')}`);
      continue;
    }
    const boxW = (c.spot.w / 100) * width;
    const boxH = (c.spot.h / 100) * height;
    const { rows, fs } = fitToBand(written, boxW, boxH, size);
    const x = Math.round((c.spot.midX / 100) * width);
    const y = Math.round((c.spot.mid / 100) * height);
    lines.push(
      `Dialogue: 0,${when},Default,,0,0,0,,{\\an5\\q2\\pos(${x},${y})\\fs${fs}\\bord${Math.max(1, Math.round(fs * 0.8) / 10)}}${rows.join('\\N')}`,
    );
  }
  return [...head, ...lines, ''].join('\n');
}

/**
 * `words` broken into rows no wider than `room` (Sprint 112), where a reader pauses: the end of a
 * phrase is best, before a word that starts one is good, elsewhere costs; rows of even width and
 * fewer rows are better. Every break is weighed at once (a short line of the script, quick).
 */
export function phraseRows(words: readonly string[], room: number): string[] {
  const n = words.length;
  if (n === 0) return [];
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= n; to++) {
    best[to] = { cost: Infinity, from: to - 1 };
    for (let from = to - 1; from >= 0; from--) {
      const row = words.slice(from, to).join(' ');
      const w = lineWidth(row);
      if (w > room && to - from > 1) break;
      const ends = to === n || PHRASE_END.test(row);
      const starts = to < n && PHRASE_START.has(words[to]!.toLowerCase());
      const slack = to === n ? 0 : ((room - w) / room) ** 2;
      const cost = best[from]!.cost + 1 + slack + (ends ? 0 : starts ? 0.6 : 2.5);
      if (cost < best[to]!.cost) best[to] = { cost, from };
    }
  }
  const rows: string[] = [];
  for (let to = n; to > 0; to = best[to]!.from)
    rows.unshift(words.slice(best[to]!.from, to).join(' '));
  return rows;
}

/** Rows of a line of the script shown at once (Sprint 112): a few words, read at a glance. */
export const CAPTION_ROWS_MAX = 2;
/** Margin of a caption's box around its words, against the letter size: sides, top and bottom. */
const CAPTION_PAD_X = 0.3;
const CAPTION_PAD_Y = 0.08;
/**
 * How far the letters of a line of the script may shrink to stay inside the band over short old
 * text (Sprint 112, asked by the owner: the band as close to the old text as it can be).
 */
export const CAPTION_SHRINK_MIN = 0.7;

/** A few words of a line of the script, when they show, and the box they sit in (if any). */
export interface CaptionPiece {
  from: number;
  to: number;
  rows: string[];
  fs: number;
  /** In pixels of the result, with the band's colour; null where nothing is covered. */
  box: {
    x: number;
    y: number;
    w: number;
    h: number;
    cx: number;
    cy: number;
    color?: string;
    /** How see-through the box is, as ASS writes it (0 solid, 255 clear); solid if left out. */
    alpha?: number;
  } | null;
}

/**
 * A line of the script at one fixed place (Sprint 114, asked by the owner): the middle of its box
 * this far down the frame, in parts of the height. Low, where people read captions, and above the
 * name, the description and the buttons a short-video app lays over the bottom fifth.
 */
export const CAPTION_FIXED_Y = 0.76;
/** Widest a row of it may be, in parts of the frame's width. */
const CAPTION_FIXED_W = 0.86;
/**
 * Its letters against the size of other texts: a little smaller than on a band, so a phrase of
 * five or six words holds one row (the owner's sample of 12-06 read well at this size).
 */
export const CAPTION_FIXED_SIZE = 0.72;
/** Its box: dark and a little see-through, so it reads on any picture and any band. */
const CAPTION_FIXED_FILL = '#000000';
const CAPTION_FIXED_ALPHA = 0x50;
const CAPTION_FIXED_ALPHA_OVER = 0x18;
/** Margin of that box above and below the words, against the letter size. */
const CAPTION_FIXED_PAD_Y = 0.25;
/**
 * Old text whose middle is this far down the frame or lower is taken as old subtitles: the fixed
 * place moves onto it when all of it together is no taller than `CAPTION_SNAP_MAX_H` (Sprint 116).
 */
export const CAPTION_SNAP_FROM = 0.6;
const CAPTION_SNAP_MAX_H = 0.2;

/**
 * A phrase shown one row at a time (Sprint 116): whole when it fits; else in two rows of about even
 * width, or in more where that breaks it at more pauses of the sentence.
 */
export function oneRowPieces(words: readonly string[], room: number): string[] {
  const phrase = words.join(' ');
  if (lineWidth(phrase) <= room) return [phrase];
  const pauses = (rows: string[]) => rows.slice(0, -1).filter((r) => PHRASE_END.test(r)).length;
  const two = twoRows(words, room);
  const many = phraseRows(words, room);
  return pauses(many) > pauses(two) ? many : two;
}

/**
 * A phrase too wide for one row in two rows of about even width (Sprint 116): the break that
 * makes the wider row narrowest, a little narrower still where the first row ends a phrase.
 * More rows only when two cannot hold it.
 */
export function twoRows(words: readonly string[], room: number): string[] {
  let best: { at: number; cost: number } | null = null;
  for (let at = 1; at < words.length; at++) {
    const a = words.slice(0, at).join(' ');
    const w = Math.max(lineWidth(a), lineWidth(words.slice(at).join(' ')));
    if (w > room) continue;
    const cost = w - (PHRASE_END.test(a) ? room * 0.6 : 0);
    if (!best || cost < best.cost) best = { at, cost };
  }
  return best
    ? [words.slice(0, best.at).join(' '), words.slice(best.at).join(' ')]
    : phraseRows(words, room);
}

/**
 * The lines of the script as they are printed (Sprint 112, asked by the owner: "cover only what
 * needs covering"). A line read over several parts is one run; it is shown a few words at a time,
 * in as many rows as the band holds at a size that reads (two at most), each piece for a share of
 * the run as long as its share of the words. Its box is the band grown only as much as the words
 * need, the same in the whole run, so the cover is no larger than the old text it hides.
 */
export function captionPieces(
  cues: readonly PlacedCue[],
  width: number,
  height: number,
  size: number,
  /** On the band of the moment, or at one fixed place (Sprint 114). */
  place: AssembleCaptionPlace = 'band',
): CaptionPiece[] {
  const runs: { text: string; parts: PlacedCue[] }[] = [];
  for (const c of cues) {
    if (!c.caption) continue;
    const text = c.text
      .replace(/<\/?(?:i|b|u|font)(?:\s[^>]*)?>/gi, '')
      .replace(/[{]/g, '(')
      .replace(/[}]/g, ')')
      .replace(/\\/g, '/')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const last = runs[runs.length - 1];
    const prev = last?.parts[last.parts.length - 1];
    if (last && last.text === text && prev && c.from - prev.to < 0.6) last.parts.push(c);
    else runs.push({ text, parts: [c] });
  }
  const want = Math.max(BAND_TEXT_MIN, Math.round(size * CAPTION_SIZE));
  const least = Math.max(BAND_TEXT_MIN, Math.round(want * CAPTION_SHRINK_MIN));
  const edge = Math.round(height * 0.045);
  const px = (s: CoverSpot) => ({ w: (s.w / 100) * width, h: (s.h / 100) * height });
  const out: CaptionPiece[] = [];
  if (place === 'fixed') {
    const fixedFs = Math.max(BAND_TEXT_MIN, Math.round(size * CAPTION_FIXED_SIZE));
    const toPx = (b: TimedSpot) => {
      const bw = (b.spot.w / 100) * width;
      const bh = (b.spot.h / 100) * height;
      const bx = (b.spot.midX / 100) * width - bw / 2;
      const by = (b.spot.mid / 100) * height - bh / 2;
      return { from: b.from, to: b.to, x: bx, y: by, r: bx + bw, b: by + bh };
    };
    // Old subtitles low in the frame (Sprint 116, the owner's hook video): the lines go where they
    // were, over all of them, so one box hides the old text and carries the new; a fixed place
    // above it would leave two blocks on the picture.
    const low = cues
      .flatMap((c) => c.bands ?? [])
      .map(toPx)
      .filter((b) => (b.y + b.b) / 2 >= height * CAPTION_SNAP_FROM);
    const snap = low.length
      ? {
          x: Math.min(...low.map((b) => b.x)),
          y: Math.min(...low.map((b) => b.y)),
          r: Math.max(...low.map((b) => b.r)),
          b: Math.max(...low.map((b) => b.b)),
        }
      : null;
    // Old subtitles erased rather than covered (Sprint 116, the owner's choice and since 12-06 the
    // default): the words go just where they were, with their outline and no box.
    const lowSpots = cues
      .flatMap((c) => c.bands ?? [])
      .filter((b) => b.spot.mid >= CAPTION_SNAP_FROM * 100);
    const erased = lowSpots.length > 0 && lowSpots.every((b) => b.spot.erase);
    // Lines of old text low in the frame spread over more than CAPTION_SNAP_MAX_H: with boxes the
    // fixed place stays, as one box over all of them would be too tall; erased, nothing is
    // covered, so the words go on the erased line shown longest (the owner's reel video, 12-06).
    const longest =
      erased && low.length
        ? low.reduce((a, b) =>
            (b.to - b.from) * (b.b - b.y) > (a.to - a.from) * (a.b - a.y) ? b : a,
          )
        : null;
    const subs =
      snap && snap.b - snap.y <= height * CAPTION_SNAP_MAX_H
        ? snap
        : snap && longest
          ? { x: snap.x, y: longest.y, r: snap.r, b: longest.b }
          : null;
    // The letters fit the old subtitles' place: as many rows as it holds at a size that reads
    // (two at most), no larger than the fixed size.
    const fit = subs
      ? (() => {
          // One row in letters about as big as the old subtitles' (the owner, 12-06: the cover
          // and the new subtitles "vẫn to"): the search's box of a line is about this much taller
          // than its letters, and its band grows past the box by BAND_GROW each side.
          const hs = low.map((b) => b.b - b.y).sort((a, b) => a - b);
          const text = hs[Math.floor(hs.length / 2)]! / (1 + 2 * BAND_GROW);
          const fs = Math.max(
            BAND_TEXT_MIN,
            Math.min(fixedFs, Math.max(Math.round(fixedFs * 0.6), Math.round(text * 0.62))),
          );
          const room = (subs.r - subs.x - 2 * CAPTION_PAD_X * fs) / (fs * BOLD_WIDER);
          return { rows: 1, fs, room: Math.max(4, room) };
        })()
      : null;
    // One place for the whole video: phrases of up to two rows, each for its share of the run.
    for (const run of runs) {
      const from = run.parts[0]!.from;
      const to = run.parts[run.parts.length - 1]!.to;
      // Phrases first, as long as two rows hold, then each phrase in its rows: a new box starts
      // where the sentence pauses, not in the middle of a phrase.
      const room = (width * CAPTION_FIXED_W) / (fixedFs * BOLD_WIDER);
      const words = run.text.split(' ');
      const groups = fit
        ? fit.rows === 1
          ? // Old subtitles one row high: the line a phrase at a time, one row each.
            phraseRows(words, fit.room * 2 * 0.9).flatMap((phrase) =>
              oneRowPieces(phrase.split(' '), fit.room).map((r) => [r]),
            )
          : phraseRows(words, fit.room * 2 * 0.9).map((phrase) =>
              lineWidth(phrase) <= fit.room ? [phrase] : twoRows(phrase.split(' '), fit.room),
            )
        : phraseRows(words, room * CAPTION_ROWS_MAX * 0.9).map((phrase) =>
            // Two rows of about even width, broken where the phrase pauses if it can.
            lineWidth(phrase) <= room ? [phrase] : twoRows(phrase.split(' '), room),
          );
      const chars = groups.reduce((n, g) => n + g.join(' ').length, 0);
      let at = from;
      // The bands of the run, in pixels: a band the box overlaps is taken into the box, so no
      // strip of it shows around the box.
      const bands = run.parts.flatMap((p) => p.bands ?? []).map(toPx);
      groups.forEach((g, gi) => {
        const end = gi === groups.length - 1 ? to : at + ((to - from) * g.join(' ').length) / chars;
        const fs = fit ? fit.fs : fixedFs;
        const widest = Math.max(0.5, ...g.map(lineWidth));
        const tw = Math.min(width, widest * fs * BOLD_WIDER + 2 * CAPTION_PAD_X * fs);
        const th = g.length * fs * 1.15 + 2 * (fit ? CAPTION_PAD_Y : CAPTION_FIXED_PAD_Y) * fs;
        const cx = subs ? (subs.x + subs.r) / 2 : width / 2;
        const cy = subs
          ? (subs.y + subs.b) / 2
          : Math.min(height - edge - th / 2, height * CAPTION_FIXED_Y);
        // The words' own box; over old subtitles it takes in the band of the moment below.
        const own = { x: cx - tw / 2, y: cy - th / 2, r: cx + tw / 2, b: cy + th / 2 };
        // Cut where a band under it comes or goes.
        const cuts = new Set([at, end]);
        for (const b of bands) for (const t of [b.from, b.to]) if (t > at && t < end) cuts.add(t);
        const times = [...cuts].sort((x, y) => x - y);
        for (let k = 0; k + 1 < times.length; k++) {
          const a = times[k]!;
          const z = times[k + 1]!;
          if (z - a < 0.05) continue;
          const mid = (a + z) / 2;
          const box = { ...own };
          for (const b of bands)
            if (mid >= b.from && mid <= b.to && b.b > box.y && b.y < box.b) {
              box.x = Math.min(box.x, b.x);
              box.y = Math.min(box.y, b.y);
              box.r = Math.max(box.r, b.r);
              box.b = Math.max(box.b, b.b);
            }
          out.push({
            from: Math.round(a * 1000) / 1000,
            to: Math.round(z * 1000) / 1000,
            rows: g,
            fs,
            box: {
              x: Math.round(Math.max(0, box.x)),
              y: Math.round(Math.max(0, box.y)),
              w: Math.round(Math.min(width, box.r) - Math.max(0, box.x)),
              h: Math.round(Math.min(height, box.b) - Math.max(0, box.y)),
              cx: Math.round(cx),
              cy: Math.round(cy),
              ...(erased && subs
                ? {}
                : {
                    color: CAPTION_FIXED_FILL,
                    // Over the old subtitles nearly solid, so the bands under it do not show
                    // through.
                    alpha: subs ? CAPTION_FIXED_ALPHA_OVER : CAPTION_FIXED_ALPHA,
                  }),
            },
          });
        }
        at = end;
      });
    }
    return out;
  }
  for (const run of runs) {
    const from = run.parts[0]!.from;
    const to = run.parts[run.parts.length - 1]!.to;
    // The bands of the run at their times; a part without lines has its one area.
    const bands: TimedSpot[] = run.parts.flatMap((p) =>
      p.bands?.length ? p.bands : p.spot ? [{ from: p.from, to: p.to, spot: p.spot }] : [],
    );
    // How wide and tall the old text usually is over the run, by the time each band shows.
    const shown = bands.reduce((n, b) => n + (b.to - b.from), 0);
    const usualW = shown
      ? bands.reduce((n, b) => n + px(b.spot).w * (b.to - b.from), 0) / shown
      : width * BAND_FILL_W;
    const thinnest = bands.length ? Math.min(...bands.map((b) => px(b.spot).h)) : Infinity;
    // As many rows as the thinnest band holds at the usual size, one at least: one row of large
    // letters reads better than two of small ones.
    const rowsAt = Math.max(
      1,
      Math.min(
        CAPTION_ROWS_MAX,
        Math.floor((thinnest - 2 * CAPTION_PAD_Y * want) / (1.15 * want)),
      ),
    );
    // Phrases no wider than the old text at the smallest size that reads, so a box rarely needs
    // to be wider than its band; never narrower than half the frame, so phrases are not cut up.
    const roomPx = Math.min(width * BAND_FILL_W, Math.max(width * 0.5, usualW * 0.96));
    const rows = phraseRows(run.text.split(' '), roomPx / (least * BOLD_WIDER));
    const groups: string[][] = [];
    for (let i = 0; i < rows.length; i += rowsAt) groups.push(rows.slice(i, i + rowsAt));
    const chars = groups.reduce((n, g) => n + g.join(' ').length, 0);
    let at = from;
    groups.forEach((g, gi) => {
      const end = gi === groups.length - 1 ? to : at + ((to - from) * g.join(' ').length) / chars;
      const widest = Math.max(0.5, ...g.map(lineWidth));
      // Cut the phrase's time where the band under it changes (or the part ends).
      const cuts = new Set([at, end]);
      for (const p of run.parts) for (const t of [p.from, p.to]) if (t > at && t < end) cuts.add(t);
      for (const b of bands) for (const t of [b.from, b.to]) if (t > at && t < end) cuts.add(t);
      const times = [...cuts].sort((x, y) => x - y);
      for (let k = 0; k + 1 < times.length; k++) {
        const a = times[k]!;
        const z = times[k + 1]!;
        if (z - a < 0.05) continue;
        const mid = (a + z) / 2;
        const part = run.parts.find((p) => mid >= p.from && mid <= p.to);
        if (!part) continue;
        // The band of this moment: of those showing, the widest (the line being hidden).
        const now = bands.filter((b) => mid >= b.from && mid <= b.to);
        const band = now.length
          ? now.reduce((x, y) => (y.spot.w > x.spot.w ? y : x)).spot
          : part.bands?.length
            ? null
            : part.spot;
        // Letters as large as fit the band, down to the size that still reads.
        const bw = band ? px(band).w : width * BAND_FILL_W;
        const bh = band ? px(band).h : Infinity;
        const fs = Math.max(
          least,
          Math.round(
            Math.min(
              want,
              Math.max(bw - 2 * CAPTION_PAD_X * least, width * 0.2) / (widest * BOLD_WIDER),
              (bh - 2 * CAPTION_PAD_Y * least) / (g.length * 1.15),
            ),
          ),
        );
        let box: CaptionPiece['box'] = null;
        if (band) {
          // The band itself, grown only where the words need more room.
          const w = Math.min(
            width,
            Math.max(bw, widest * fs * BOLD_WIDER + 2 * CAPTION_PAD_X * fs),
          );
          const h = Math.min(height, Math.max(bh, g.length * fs * 1.15 + 2 * CAPTION_PAD_Y * fs));
          const cx = Math.min(width - w / 2, Math.max(w / 2, (band.midX / 100) * width));
          const cy = Math.min(
            height - edge - h / 2,
            Math.max(edge + h / 2, (band.mid / 100) * height),
          );
          box = {
            x: Math.round(cx - w / 2),
            y: Math.round(cy - h / 2),
            w: Math.round(w),
            h: Math.round(h),
            cx: Math.round(cx),
            cy: Math.round(cy),
            ...(band.color ? { color: band.color } : {}),
          };
        }
        out.push({
          from: Math.round(a * 1000) / 1000,
          to: Math.round(z * 1000) / 1000,
          rows: g,
          fs: box ? fs : want,
          box,
        });
      }
      at = end;
    });
  }
  return out;
}

/** Frames a second of an assembled video: its parts may differ, the result has one rate. */
export const ASSEMBLE_FPS = 30;
/**
 * How the music gives way to a voice. `mix` bounds it: however loud the voice is, the music loses
 * at most about 8 dB and is still heard. Without it a loud voice silenced the music altogether.
 */
const ASSEMBLE_DUCK = 'threshold=0.01:ratio=20:attack=30:release=500:makeup=1:mix=0.6';
const ASSEMBLE_SOUND = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
/**
 * Holds the mix of the parts' sound, the music and the voice under full scale (Sprint 113): peaks
 * are pressed down to −1 dBFS without raising the rest (`level=0`).
 */
export const ASSEMBLE_LIMITER = 'alimiter=limit=0.891:level=0';
/**
 * Music files differ a lot in loudness, and a piece may start very quietly: at a fifth of its
 * volume such music was not heard under a voice at all (Sprint 88). So the music is first brought
 * to one loudness (EBU R 128, −16 LUFS, with its quiet and loud passages closer together), and
 * the volume asked for then means the same for every file.
 */
export const MUSIC_LEVEL = 'loudnorm=I=-16:TP=-1.5:LRA=7';
/** The music cut to `length`, levelled, in the sound format of the mix, at its volume. */
const musicSound = (volume: number, length: number) =>
  `atrim=0:${length},${MUSIC_LEVEL},${ASSEMBLE_SOUND},volume=${volume}`;

/**
 * FFmpeg arguments that lay the parts end to end in one frame size and rate, each part's sound
 * under its picture (silence where a part has none), and the music under the whole, repeated
 * when it is shorter and faded out over the last second.
 */
export function assembleArgs(o: {
  parts: readonly AssemblePart[];
  music: { file: string; volume: number } | null;
  /**
   * A voice-over laid over the video, cut where the video ends (Sprint 63). It starts `startSec`
   * seconds into the result (Sprint 64).
   */
  voice?: { file: string; volume: number; startSec?: number } | null;
  /** Lower the music while the voice speaks. */
  duck?: boolean;
  clipVolume: number;
  width: number;
  height: number;
  fit: AssembleInput['fit'];
  background: string;
  quality: AssembleInput['quality'];
  /** Seconds each part fades into the next (0: laid end to end). */
  transitionSec?: number;
  /** The texts are in ASSEMBLE_TEXT_FILE of FFmpeg's working folder. */
  texts?: boolean;
  /** The owner's logo over the whole video, under the texts (Sprint 114). */
  logo?: { file: string } & VideoInput['logo'];
  out: string;
}): { args: string[]; durationSec: number } {
  const { width: W, height: H } = o;
  const args = ['-hide_banner', '-nostdin', '-y', '-v', 'error'];
  for (const p of o.parts)
    args.push(
      // A still picture is read over and over at the video's rate for as long as it shows.
      ...(p.still
        ? ['-loop', '1', '-framerate', String(ASSEMBLE_FPS), '-t', String(p.length)]
        : ['-ss', String(p.start), '-t', String(p.length)]),
      '-i',
      p.file,
    );
  if (o.music) args.push('-stream_loop', '-1', '-i', o.music.file);
  if (o.voice) args.push('-i', o.voice.file);
  const logoIdx = o.parts.length + (o.music ? 1 : 0) + (o.voice ? 1 : 0);
  if (o.logo) args.push('-i', o.logo.file);
  const frame =
    o.fit === 'cover'
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`
      : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x${o.background.slice(1)}`;
  const graph: string[] = [];
  const T = o.parts.length > 1 ? (o.transitionSec ?? 0) : 0;
  const total = assembledLength(o.parts, T);
  for (const [i, p] of o.parts.entries()) {
    // Old text is hidden on the part's own picture, before it is cropped or padded to the frame.
    const covered =
      p.covers?.length && p.width && p.height
        ? coverFilters(p.covers, p.width, p.height, `${i}:v:0`, `p${i}`, p.start)
        : null;
    if (covered) graph.push(...covered.graph);
    // A part whose picture ends early holds its last frame, so picture and sound stay together.
    graph.push(
      `[${covered ? covered.label : `${i}:v:0`}]${frame},setsar=1,fps=${ASSEMBLE_FPS},format=yuv420p,tpad=stop_mode=clone:stop_duration=${p.length},trim=0:${p.length},setpts=PTS-STARTPTS,settb=AVTB[v${i}]`,
    );
    graph.push(
      p.hasAudio && o.clipVolume > 0
        ? `[${i}:a:0]${ASSEMBLE_SOUND},volume=${o.clipVolume},apad,atrim=0:${p.length},asetpts=PTS-STARTPTS[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=0:${p.length}[a${i}]`,
    );
  }
  const picture = o.texts || o.logo ? '[joined]' : '[v]';
  if (T > 0) {
    // Each part fades into the next: picture and sound overlap for T seconds at every joint.
    let offset = 0;
    for (let i = 1; i < o.parts.length; i++) {
      offset = Math.round((offset + o.parts[i - 1]!.length - T) * 1000) / 1000;
      const last = i === o.parts.length - 1;
      graph.push(
        `[${i === 1 ? 'v0' : `x${i - 1}`}][v${i}]xfade=transition=fade:duration=${T}:offset=${offset}${last ? picture : `[x${i}]`}`,
        `[${i === 1 ? 'a0' : `y${i - 1}`}][a${i}]acrossfade=d=${T}:c1=tri:c2=tri${last ? '[sound]' : `[y${i}]`}`,
      );
    }
  } else {
    const laid = o.parts.map((_, i) => `[v${i}][a${i}]`).join('');
    graph.push(`${laid}concat=n=${o.parts.length}:v=1:a=1${picture}[sound]`);
  }
  let shown = '[joined]';
  if (o.logo) {
    // The logo, scaled to its share of the width, in its corner (as on a processed video).
    const margin = Math.round((Math.min(W, H) * o.logo.marginPct) / 100);
    const lw = Math.max(2, Math.round((W * o.logo.sizePct) / 100));
    const opacity = o.logo.opacity < 1 ? `,colorchannelmixer=aa=${o.logo.opacity}` : '';
    const [x, y] = LOGO_AT[o.logo.position].map((e) => e.replace(/M/g, String(margin)));
    graph.push(
      `[${logoIdx}:v]scale=${lw}:-2,format=rgba${opacity}[logo]`,
      `[joined][logo]overlay=${x}:${y}:format=auto:eof_action=repeat,format=yuv420p${o.texts ? '[logoed]' : '[v]'}`,
    );
    shown = '[logoed]';
  }
  if (o.texts) graph.push(`${shown}subtitles=${ASSEMBLE_TEXT_FILE}:charenc=UTF-8[v]`);
  // The sound: the parts, then the music and the voice over them.
  const mixed = ['[sound]'];
  const voiceIdx = o.parts.length + (o.music ? 1 : 0);
  const duck = !!(o.voice && o.music && o.duck);
  if (o.voice) {
    const wait = Math.round((o.voice.startSec ?? 0) * 1000);
    graph.push(
      `[${voiceIdx}:a:0]${ASSEMBLE_SOUND},volume=${o.voice.volume}${wait > 0 ? `,adelay=${wait}:all=1` : ''},apad,atrim=0:${total}${duck ? ',asplit=2[voice][key]' : '[voice]'}`,
    );
  }
  if (o.music) {
    const fade = Math.min(1, total / 2);
    graph.push(
      `[${o.parts.length}:a:0]${musicSound(o.music.volume, total)},afade=t=out:st=${Math.round((total - fade) * 1000) / 1000}:d=${fade}${duck ? '[loud]' : '[music]'}`,
    );
    // While the voice speaks the music is pressed down, and comes back half a second after.
    if (duck) graph.push(`[loud][key]sidechaincompress=${ASSEMBLE_DUCK}[music]`);
    mixed.push('[music]');
  }
  if (o.voice) mixed.push('[voice]');
  const audio = mixed.length > 1 ? '[a]' : '[sound]';
  // The sounds are added, not averaged, so each keeps its volume; where they are loud together
  // the sum could pass full scale and crackle, so it is held just under it (−1 dBFS).
  if (mixed.length > 1)
    graph.push(
      `${mixed.join('')}amix=inputs=${mixed.length}:duration=first:normalize=0,${ASSEMBLE_LIMITER}[a]`,
    );
  args.push(
    '-filter_complex',
    graph.join(';'),
    '-map',
    '[v]',
    '-map',
    audio,
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    '-c:v',
    'libx264',
    '-preset',
    o.quality === 'high' ? 'slow' : 'veryfast',
    '-crf',
    o.quality === 'high' ? '18' : '23',
    '-pix_fmt',
    'yuv420p',
    '-t',
    String(total),
    '-map_metadata',
    '-1',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    o.out,
  );
  return { args, durationSec: total };
}

/** FFmpeg arguments to save one frame of a finished output as a JPEG cover picture. */
export function coverArgs(
  video: string,
  atSec: number,
  durationSec: number,
  out: string,
): string[] {
  const at = Math.max(0, Math.min(atSec, durationSec - 0.1));
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-v',
    'error',
    '-ss',
    String(Math.round(at * 1000) / 1000),
    '-i',
    video,
    '-frames:v',
    '1',
    '-q:v',
    '2',
    '-map_metadata',
    '-1',
    out,
  ];
}

/** Seconds of output written so far, from FFmpeg's -progress lines. */
export function progressSec(chunk: string): number | null {
  let sec: number | null = null;
  for (const m of chunk.matchAll(/^out_time_(?:us|ms)=(\d+)$/gm)) sec = Number(m[1]) / 1e6;
  return sec;
}

/** Runs FFmpeg; stops it when the job is cancelled. Rejects with the end of its error output. */
export function runFfmpeg(
  bin: string,
  args: string[],
  opts: { signal: AbortSignal; onProgress?: (sec: number) => void; cwd?: string },
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (opts.signal.aborted) return reject(new Error('Đã dừng'));
    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    });
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => {
      const sec = progressSec(c);
      if (sec !== null) opts.onProgress?.(sec);
    });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      err = (err + c).slice(-2000);
    });
    const stop = () => child.kill('SIGKILL');
    opts.signal.addEventListener('abort', stop, { once: true });
    child.on('error', (e) => {
      opts.signal.removeEventListener('abort', stop);
      reject(e);
    });
    child.on('close', (code) => {
      opts.signal.removeEventListener('abort', stop);
      if (opts.signal.aborted) return reject(new Error('Đã dừng'));
      if (code === 0) return resolve();
      const last = err.trim().split('\n').slice(-3).join(' ').slice(0, 500);
      reject(new Error(last || `FFmpeg thoát với mã ${code}`));
    });
  });
}

/** Runs FFmpeg and returns what it writes to stdout (raw frames), up to `maxBytes`. */
export function captureFfmpeg(
  bin: string,
  args: string[],
  opts: { signal: AbortSignal; maxBytes: number; timeoutMs: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (opts.signal.aborted) return reject(new Error('Đã dừng'));
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let size = 0;
    let err = '';
    let why: string | null = null;
    const stop = (reason: string) => {
      why ??= reason;
      child.kill('SIGKILL');
    };
    const onAbort = () => stop('Đã dừng');
    const timer = setTimeout(() => stop('FFmpeg chạy quá thời gian'), opts.timeoutMs);
    opts.signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > opts.maxBytes) return stop('FFmpeg trả quá nhiều dữ liệu');
      out.push(c);
    });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      err = (err + c).slice(-2000);
    });
    const done = () => {
      clearTimeout(timer);
      opts.signal.removeEventListener('abort', onAbort);
    };
    child.on('error', (e) => {
      done();
      reject(e);
    });
    child.on('close', (code) => {
      done();
      if (why) return reject(new Error(why));
      if (code === 0) return resolve(Buffer.concat(out));
      const last = err.trim().split('\n').slice(-3).join(' ').slice(0, 500);
      reject(new Error(last || `FFmpeg thoát với mã ${code}`));
    });
  });
}
