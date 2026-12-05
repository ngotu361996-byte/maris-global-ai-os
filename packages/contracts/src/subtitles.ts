import { z } from 'zod';
import type { WorkerJobStatus } from './worker-jobs';

/**
 * Subtitles (Sprint 53, Media AI Sprint B): speech of a video or audio of the content library made
 * into timed text by a worker (Whisper in the Media AI container), or imported from an SRT file.
 * A person fixes it by hand, the AI translates it into another language (an AI task under the cost
 * governor), and a video job can print it on the picture. Downloads are SRT or WebVTT.
 */

/** Languages a subtitle can be in (and that the AI translates to). */
export const SUBTITLE_LANGUAGES = [
  'vi',
  'en',
  'zh',
  'th',
  'id',
  'ms',
  'ko',
  'ja',
  'fr',
  'de',
  'es',
] as const;
export type SubtitleLanguage = (typeof SUBTITLE_LANGUAGES)[number];
export const SUBTITLE_LANGUAGE_LABEL: Record<SubtitleLanguage, string> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  zh: 'Tiếng Trung',
  th: 'Tiếng Thái',
  id: 'Tiếng Indonesia',
  ms: 'Tiếng Mã Lai',
  ko: 'Tiếng Hàn',
  ja: 'Tiếng Nhật',
  fr: 'Tiếng Pháp',
  de: 'Tiếng Đức',
  es: 'Tiếng Tây Ban Nha',
};
/** What the worker is told about the spoken language: one of them, or detect it. */
export const TRANSCRIBE_LANGUAGES = ['auto', ...SUBTITLE_LANGUAGES] as const;
export type TranscribeLanguage = (typeof TRANSCRIBE_LANGUAGES)[number];

export const SUBTITLE_LIMITS = {
  cuesMax: 3000,
  cueTextMax: 300,
  /** Longest video or audio a worker transcribes. */
  transcribeMaxMin: 120,
  /** Longest subtitle the AI translates in one task. */
  translateMaxCues: 800,
  /** Size of an imported SRT or WebVTT file. */
  importMaxChars: 500_000,
  titleMax: 120,
} as const;

/** Subtitles printed on the picture: text size and place. */
export const SUBTITLE_SIZES = ['small', 'medium', 'large'] as const;
export const SUBTITLE_SIZE_LABEL: Record<(typeof SUBTITLE_SIZES)[number], string> = {
  small: 'Nhỏ',
  medium: 'Vừa',
  large: 'Lớn',
};
/** 'cover': on the largest area the job covers (old subtitles), so the new ones take their place. */
export const SUBTITLE_POSITIONS = ['bottom', 'middle', 'top', 'cover'] as const;
export const SUBTITLE_POSITION_LABEL: Record<(typeof SUBTITLE_POSITIONS)[number], string> = {
  bottom: 'Dưới',
  middle: 'Giữa',
  top: 'Trên',
  cover: 'Đè lên vùng che',
};
export const subtitleStyleSchema = z
  .object({
    size: z.enum(SUBTITLE_SIZES).default('medium'),
    position: z.enum(SUBTITLE_POSITIONS).default('bottom'),
  })
  .strict()
  .default({ size: 'medium', position: 'bottom' });
export type SubtitleStyle = z.output<typeof subtitleStyleSchema>;

const sec = z
  .number()
  .finite()
  .min(0)
  .max(24 * 3600);
export const cueSchema = z
  .object({
    start: sec,
    end: sec,
    text: z
      .string()
      .max(SUBTITLE_LIMITS.cueTextMax, `Mỗi dòng phụ đề tối đa ${SUBTITLE_LIMITS.cueTextMax} ký tự`)
      .transform((t) => t.replace(/\r/g, '').trim())
      .pipe(z.string().min(1, 'Dòng phụ đề không được trống')),
  })
  .strict()
  .refine((c) => c.end > c.start, { message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu' });
export type Cue = z.output<typeof cueSchema>;

/** Cues in time order (a cue may start before the previous one ends, as in many SRT files). */
export const cuesSchema = z
  .array(cueSchema)
  .max(SUBTITLE_LIMITS.cuesMax, `Tối đa ${SUBTITLE_LIMITS.cuesMax} dòng phụ đề`)
  .refine((cs) => cs.every((c, i) => i === 0 || c.start >= cs[i - 1]!.start), {
    message: 'Các dòng phụ đề phải theo thứ tự thời gian',
  });

export const createSubtitleSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('transcribe'),
      language: z.enum(TRANSCRIBE_LANGUAGES).default('auto'),
      /** Only this worker; null lets any worker with Media AI speech take it. */
      targetDeviceId: z.uuid().nullable().default(null),
    })
    .strict(),
  z
    .object({
      mode: z.literal('import'),
      language: z.enum(SUBTITLE_LANGUAGES),
      /** The text of an SRT or WebVTT file. */
      file: z.string().min(1).max(SUBTITLE_LIMITS.importMaxChars),
    })
    .strict(),
]);
export type CreateSubtitle = z.input<typeof createSubtitleSchema>;

export const updateSubtitleSchema = z
  .object({
    title: z.string().trim().min(1).max(SUBTITLE_LIMITS.titleMax).optional(),
    /** Set when the speech's language was not recognised, or was wrong. */
    language: z.enum(SUBTITLE_LANGUAGES).optional(),
    cues: cuesSchema.optional(),
    /** The revision the person edited; a newer one on the server means someone else saved first. */
    revision: z.number().int().min(1),
  })
  .strict();
export type UpdateSubtitle = z.input<typeof updateSubtitleSchema>;

export const translateSubtitleSchema = z
  .object({
    language: z.enum(SUBTITLE_LANGUAGES),
    /** The most the AI task may spend. */
    budgetUsd: z.number().min(0.01).max(20).default(0.5),
    agentId: z.uuid().nullable().default(null),
  })
  .strict();
export type TranslateSubtitle = z.input<typeof translateSubtitleSchema>;

/** What a worker sends back after transcribing (the JSON of the Media AI container). */
export const transcriptResultSchema = z.object({
  language: z.string().trim().min(2).max(10),
  languageProbability: z.number().min(0).max(1).optional(),
  durationSec: sec,
  segments: z
    .array(z.object({ start: sec, end: sec, text: z.string().max(5000) }))
    .max(SUBTITLE_LIMITS.cuesMax * 2),
});
export type TranscriptResult = z.input<typeof transcriptResultSchema>;

export const SUBTITLE_SOURCES = ['speech', 'translation', 'import'] as const;
export type SubtitleSource = (typeof SUBTITLE_SOURCES)[number];
export const SUBTITLE_SOURCE_LABEL: Record<SubtitleSource, string> = {
  speech: 'Nhận dạng lời nói',
  translation: 'AI dịch',
  import: 'Nhập từ tệp',
};
export const SUBTITLE_STATUSES = ['transcribing', 'translating', 'ready', 'failed'] as const;
export type SubtitleStatus = (typeof SUBTITLE_STATUSES)[number];
export const SUBTITLE_STATUS_LABEL: Record<SubtitleStatus, string> = {
  transcribing: 'Đang nhận dạng lời nói',
  translating: 'AI đang dịch',
  ready: 'Sẵn sàng',
  failed: 'Lỗi',
};
export const SUBTITLE_FORMATS = ['srt', 'vtt'] as const;
export type SubtitleFormat = (typeof SUBTITLE_FORMATS)[number];

export interface SubtitleJob {
  id: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  deviceName: string | null;
  errorMessage: string | null;
}

export interface SubtitleResponse {
  id: string;
  assetId: string;
  title: string;
  language: SubtitleLanguage | null;
  source: SubtitleSource;
  /** The subtitle this one was translated from. */
  fromId: string | null;
  status: SubtitleStatus;
  revision: number;
  cueCount: number;
  /** End of the last cue, in seconds. */
  durationSec: number;
  /** For speech: the language Whisper detected, and how sure it was. */
  detectedLanguage: string | null;
  job: SubtitleJob | null;
  aiTaskId: string | null;
  errorMessage: string | null;
  createdByName: string;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface SubtitleDetailResponse extends SubtitleResponse {
  cues: Cue[];
}
export interface SubtitlesResponse {
  subtitles: SubtitleResponse[];
  /** Workers that can transcribe (Media AI with the speech pack). */
  workers: { id: string; name: string; online: boolean }[];
}

// ------------------------------------------------------------------------------- localization

/**
 * A localization run (Sprint 60, the agent "AI Phụ đề và Bản địa hóa"): one request makes a video
 * ready for another language. It does in order what a person did by hand: the speech becomes a
 * subtitle on a worker (or a ready one is used), the AI translates it, and a voice reads the
 * translation at the subtitle's times. The results are an ordinary subtitle and an audio item in
 * draft, which the video form then uses; nothing is rendered or published by the run.
 */
export const LOCALIZATION_STATUSES = [
  'transcribing',
  'translating',
  'dubbing',
  'ready',
  'failed',
] as const;
export type LocalizationStatus = (typeof LOCALIZATION_STATUSES)[number];
export const LOCALIZATION_STATUS_LABEL: Record<LocalizationStatus, string> = {
  transcribing: 'Đang nhận dạng lời nói',
  translating: 'AI đang dịch phụ đề',
  dubbing: 'Đang lồng tiếng',
  ready: 'Xong',
  failed: 'Lỗi',
};
/** A dubbing that has not ended after this long was cut off (the server restarted). */
export const LOCALIZATION_DUB_STALE_MIN = 20;
/** The voices a run may read with (those of dubbing), or taking turns. */
export const LOCALIZATION_VOICES = [
  'auto',
  'nova',
  'coral',
  'shimmer',
  'onyx',
  'ash',
  'echo',
  'azure-hoaimy',
  'azure-namminh',
  'azure-mai-grant',
  'azure-mai-harper',
  'eleven-nu',
  'eleven-nam',
  'eleven-nu-2',
  'eleven-nam-2',
  'eleven-en-jessica',
  'eleven-en-liam',
  'eleven-en-sarah',
  'eleven-en-brian',
  'eleven-en-charlie',
  'eleven-en-laura',
] as const;

/** A run as asked, before the style is checked against the voice (see `localizeSchema`). */
export const localizeBaseSchema = z
  .object({
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
    /** Also make a voice track that reads the subtitle. */
    dub: z.boolean().default(true),
    voice: z.enum(LOCALIZATION_VOICES).default('auto'),
    /** How the voice should read (Sprint 89), as for dubbing a subtitle; null is its own way. */
    style: z.string().trim().max(300).nullable().default(null),
    /** The most the AI translation may spend. */
    budgetUsd: z.number().min(0.01).max(20).default(0.5),
    /** Only this worker transcribes; null lets any worker with Media AI speech take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .strict()
  // The Azure voices read Vietnamese only (Sprint 80).
  .refine((v) => !v.dub || !v.voice.startsWith('azure-') || v.language === 'vi', {
    message: 'Giọng của Azure chỉ đọc tiếng Việt: hãy chọn giọng khác cho ngôn ngữ này',
    path: ['voice'],
  });
export type LocalizeInput = z.input<typeof localizeBaseSchema>;

export interface LocalizationResponse {
  id: string;
  assetId: string;
  language: SubtitleLanguage;
  dub: boolean;
  /** The voice and the style the run reads with (Sprint 89). */
  voice: (typeof LOCALIZATION_VOICES)[number];
  style: string | null;
  status: LocalizationStatus;
  /** What is going on in the current step, when there is something to say. */
  note: string | null;
  /** The subtitle of the speech the run started from. */
  speechSubtitleId: string | null;
  /** The subtitle in the run's language, once there is one. */
  subtitleId: string | null;
  /** The voice track (an audio item in draft), once it is made. */
  voiceItemId: string | null;
  errorMessage: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}
export interface LocalizationsResponse {
  /** The latest run for this video or audio, if any. */
  localization: LocalizationResponse | null;
}

// ------------------------------------------------------------------------------- file formats

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function stamp(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

/** SubRip text of the cues. */
export function toSrt(cues: readonly Cue[]): string {
  return cues
    .map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`)
    .join('\n');
}

/** WebVTT text of the cues. */
export function toVtt(cues: readonly Cue[]): string {
  const body = cues
    .map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

const TIME = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
const parseTime = (s: string): number | null => {
  const m = TIME.exec(s);
  if (!m) return null;
  return (
    Number(m[1] ?? 0) * 3600 +
    Number(m[2]) * 60 +
    Number(m[3]) +
    Number(m[4]!.padEnd(3, '0')) / 1000
  );
};

/**
 * Cues of an SRT or WebVTT file. Blocks without a valid time line are skipped; text keeps its
 * line breaks, formatting tags are removed. Throws when nothing usable is found.
 */
export function parseSubtitleFile(text: string): Cue[] {
  const blocks = text
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split('-->');
    const start = parseTime(a ?? '');
    const end = parseTime(b ?? '');
    const body = lines
      .slice(at + 1)
      .join('\n')
      .replace(/<[^>]*>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .trim();
    if (start === null || end === null || end <= start || !body) continue;
    cues.push({ start, end, text: body.slice(0, SUBTITLE_LIMITS.cueTextMax) });
  }
  if (cues.length === 0)
    throw new Error('Không đọc được dòng phụ đề nào (cần tệp SRT hoặc WebVTT)');
  cues.sort((x, y) => x.start - y.start);
  return cues.slice(0, SUBTITLE_LIMITS.cuesMax);
}

/**
 * Whisper's segments as cues: empty text dropped, long segments split at sentence or word breaks
 * so that each cue stays readable (at most about two lines), times spread by length.
 */
export function segmentsToCues(
  segments: readonly { start: number; end: number; text: string }[],
  maxChars = 84,
): Cue[] {
  const cues: Cue[] = [];
  for (const s of segments) {
    const text = s.text.replace(/\s+/g, ' ').trim();
    if (!text || !(s.end > s.start)) continue;
    const parts = splitText(text, maxChars);
    const total = parts.reduce((n, p) => n + p.length, 0);
    let t = s.start;
    for (const [i, p] of parts.entries()) {
      const end = i === parts.length - 1 ? s.end : t + ((s.end - s.start) * p.length) / total;
      cues.push({
        start: round3(t),
        end: round3(end),
        text: p.slice(0, SUBTITLE_LIMITS.cueTextMax),
      });
      t = end;
    }
  }
  return cues.slice(0, SUBTITLE_LIMITS.cuesMax);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function splitText(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf(', '),
    );
    if (cut < max / 3) cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Cues for a cut of a video: only those that show between start and start + length, moved so the
 * cut starts at 0 (what FFmpeg's subtitles filter sees after -ss).
 */
export function shiftCues(cues: readonly Cue[], start: number, length: number): Cue[] {
  const end = start + length;
  return cues
    .filter((c) => c.end > start && c.start < end)
    .map((c) => ({
      start: round3(Math.max(0, c.start - start)),
      end: round3(Math.min(length, c.end - start)),
      text: c.text,
    }))
    .filter((c) => c.end > c.start);
}
