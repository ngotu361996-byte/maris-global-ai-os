import { z } from 'zod';
import { DEVICE_KINDS, type DeviceKind, WORKER_CAPABILITIES_MAX } from './devices';
import { devTestProfileSchema } from './dev';
import { subtitleStyleSchema, TRANSCRIBE_LANGUAGES } from './subtitles';

/**
 * Work for workers (spec Part 26). Each kind is implemented inside the worker program; there is no
 * kind that runs a shell command. `code.run` runs Python or Node code only inside a locked-down
 * Docker container, only on a device of kind code_runner whose owner started the worker with
 * --allow-code, and only for people with the infra.code permission.
 */
export const WORKER_JOB_KINDS = [
  'diagnostics',
  'ollama.generate',
  'test.wait',
  'code.run',
  'media.image',
  'media.video',
  'dev.test',
  'media.ai.image',
  'media.transcribe',
  'media.find_text',
  'media.analyze',
  'media.assemble',
] as const;
export type WorkerJobKind = (typeof WORKER_JOB_KINDS)[number];
/**
 * Kinds that only MARIS itself queues, from a screen that checks what they work on (e.g. an image
 * job from the content library, which checks the image's rights). They cannot be queued or retried
 * from the jobs screen.
 */
export const INTERNAL_JOB_KINDS = [
  'media.image',
  'media.video',
  'dev.test',
  'media.ai.image',
  'media.transcribe',
  'media.find_text',
  'media.analyze',
  'media.assemble',
] as const satisfies readonly WorkerJobKind[];
/** Kinds that run code from a person or a repository: Code Runner devices and infra.code only. */
export const CODE_JOB_KINDS = ['code.run', 'dev.test'] as const satisfies readonly WorkerJobKind[];
export const isCodeJobKind = (k: string) => (CODE_JOB_KINDS as readonly string[]).includes(k);
export const isInternalJobKind = (k: string) =>
  (INTERNAL_JOB_KINDS as readonly string[]).includes(k);
/** Kinds a person can queue on the jobs screen. */
export const MANUAL_JOB_KINDS = WORKER_JOB_KINDS.filter((k) => !isInternalJobKind(k));

export const WORKER_JOB_KIND_INFO: Record<
  WorkerJobKind,
  { label: string; description: string; timeoutSec: number }
> = {
  diagnostics: {
    label: 'Kiểm tra máy',
    description: 'Báo cáo chi tiết hệ điều hành, CPU, RAM, ổ đĩa, GPU, Node.js và độ trễ tới MARIS',
    timeoutSec: 60,
  },
  'ollama.generate': {
    label: 'AI cục bộ (Ollama)',
    description: 'Chạy một model trên Ollama của chính máy đó (127.0.0.1:11434), không tốn phí API',
    timeoutSec: 900,
  },
  'test.wait': {
    label: 'Việc thử',
    description: 'Đếm giây và báo tiến độ, để thử phân việc, hủy và chuyển máy',
    timeoutSec: 900,
  },
  'code.run': {
    label: 'Chạy mã trong sandbox',
    description:
      'Chạy mã Python hoặc Node.js trong container Docker cách ly: không mạng, không ghi đĩa, giới hạn RAM, CPU và thời gian',
    timeoutSec: 120,
  },
  'media.video': {
    label: 'Xử lý video',
    description:
      'Cắt đoạn, đổi tỉ lệ khung hình, gắn logo, giảm nhiễu, tăng nét, lồng giọng đọc và tạo ảnh bìa bằng FFmpeg trên máy Worker',
    timeoutSec: 3600,
  },
  'dev.test': {
    label: 'Kiểm thử mã nguồn',
    description:
      'Chạy lệnh cài đặt, build và kiểm thử của một kho mã trong container Docker trên máy Code Runner (AI Development Studio)',
    timeoutSec: 3600,
  },
  'media.image': {
    label: 'Xử lý ảnh',
    description:
      'Chuẩn hóa kích thước, đổi tỉ lệ khung hình, tạo thumbnail và gắn logo cho ảnh trong kho nội dung',
    timeoutSec: 600,
  },
  'media.ai.image': {
    label: 'Sửa ảnh bằng AI',
    description:
      'Chạy kế hoạch chỉnh sửa đã duyệt (tách nền, phóng to, nền trắng, cỡ theo nền tảng) bằng mô hình AI trong container Media AI trên máy Worker',
    timeoutSec: 1800,
  },
  'media.transcribe': {
    label: 'Nhận dạng lời nói',
    description:
      'Chuyển lời nói trong video hoặc âm thanh của kho nội dung thành phụ đề có thời gian (Whisper trong container Media AI trên máy Worker)',
    timeoutSec: 3 * 3600,
  },
  'media.find_text': {
    label: 'Tìm chữ trong video',
    description:
      'Tìm chỗ có chữ in sẵn trong hình của một video (phụ đề cũ, watermark) để che đi, bằng mô hình tìm chữ trong container Media AI trên máy Worker',
    timeoutSec: 900,
  },
  'media.analyze': {
    label: 'Chia cảnh video',
    description:
      'Tìm các chỗ chuyển cảnh trong một video của kho nội dung và làm một bảng ảnh đại diện của từng cảnh, bằng FFmpeg trên máy Worker',
    timeoutSec: 900,
  },
  'media.assemble': {
    label: 'Dựng video nhiều đoạn',
    description:
      'Ghép các đoạn của một hay nhiều video trong kho nội dung thành một video, thêm nhạc nền, bằng FFmpeg trên máy Worker',
    timeoutSec: 3600,
  },
};

// ------------------------------------------------------------------------- media.image

/** Output sizes for the platforms (spec Part 13: chuẩn hóa kích thước, thumbnail, tỉ lệ khung hình). */
export const IMAGE_PRESETS = [
  'feed_square',
  'feed_portrait',
  'story',
  'landscape',
  'thumbnail',
  'original',
] as const;
export type ImagePreset = (typeof IMAGE_PRESETS)[number];
export const IMAGE_PRESET_INFO: Record<
  ImagePreset,
  { label: string; hint: string; width: number | null; height: number | null }
> = {
  feed_square: {
    label: 'Vuông 1:1',
    hint: 'Bài đăng Facebook, Instagram',
    width: 1080,
    height: 1080,
  },
  feed_portrait: {
    label: 'Dọc 4:5',
    hint: 'Bài đăng Instagram, Facebook',
    width: 1080,
    height: 1350,
  },
  story: { label: 'Dọc 9:16', hint: 'Story, Reels, TikTok', width: 1080, height: 1920 },
  landscape: { label: 'Ngang 16:9', hint: 'Banner, website, Facebook', width: 1920, height: 1080 },
  thumbnail: { label: 'Thumbnail', hint: 'Ảnh bìa YouTube 1280×720', width: 1280, height: 720 },
  original: { label: 'Giữ cỡ gốc', hint: 'Chỉ gắn logo hoặc chỉnh ảnh', width: null, height: null },
};
export const IMAGE_FITS = ['cover', 'contain'] as const;
export const IMAGE_FIT_LABEL: Record<(typeof IMAGE_FITS)[number], string> = {
  cover: 'Cắt cho vừa khung (giữ phần chính của ảnh)',
  contain: 'Giữ trọn ảnh, thêm nền vào chỗ trống',
};
export const LOGO_POSITIONS = [
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
] as const;
export const LOGO_POSITION_LABEL: Record<(typeof LOGO_POSITIONS)[number], string> = {
  'top-left': 'Góc trên trái',
  'top-right': 'Góc trên phải',
  'bottom-left': 'Góc dưới trái',
  'bottom-right': 'Góc dưới phải',
  center: 'Giữa ảnh',
};
export const IMAGE_FORMATS = ['jpeg', 'webp', 'png'] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];
export const MEDIA_LIMITS = {
  /** Largest source image or logo, in MB. */
  imageMaxMb: 50,
  /** Largest source image, in pixels (about 100 megapixels), so a crafted file cannot exhaust RAM. */
  maxInputPixels: 100_000_000,
  /** Largest source video or voice-over, in MB (the content library's own limit may be lower). */
  videoMaxMb: 4096,
  /** Longest part of a video that one job renders, in seconds. */
  videoMaxSec: 3 * 3600,
} as const;

/** Video outputs: the image sizes except the YouTube thumbnail, which is a picture. */
export const VIDEO_PRESETS = [
  'feed_square',
  'feed_portrait',
  'story',
  'landscape',
  'original',
] as const satisfies readonly ImagePreset[];
export type VideoPreset = (typeof VIDEO_PRESETS)[number];
/** The output name of a video job's cover picture (ảnh bìa, cắt từ một khung hình). */
export const VIDEO_COVER = 'cover' as const;
/** The output name of an assembly job's one video. */
export const VIDEO_ASSEMBLED = 'assembled' as const;
/**
 * Assembling (Sprint 61, skill vid.assemble): at most `clipsMax` parts, each at least
 * `clipMinSec` long, laid end to end into one video of at most `totalMaxSec`.
 */
export const ASSEMBLE_LIMITS = {
  clipsMax: 12,
  clipMinSec: 0.5,
  totalMaxSec: 600,
  /** How long one part fades into the next (Sprint 62); a part is then at least twice as long. */
  transitionSec: 0.5,
  textsMax: 3,
  textMaxChars: 120,
  textSecMax: 10,
  /** The longest line printed over one part (Sprint 110). */
  captionMaxChars: 200,
  /** How long a still picture opens or closes the video (Sprint 103). */
  stillSecMin: 1,
  stillSecMax: 10,
  stillSecDefault: 3,
} as const;
/** How one part of an assembled video gives way to the next. */
/** Where the lines of the script go on an assembled video (Sprint 114). */
export const ASSEMBLE_CAPTION_PLACES = ['fixed', 'band'] as const;
export type AssembleCaptionPlace = (typeof ASSEMBLE_CAPTION_PLACES)[number];
export const ASSEMBLE_CAPTION_PLACE_LABEL: Record<AssembleCaptionPlace, string> = {
  fixed: 'Cố định một chỗ phía dưới (nên dùng)',
  band: 'Nằm trên dải che chữ cũ của từng lúc',
};
export const ASSEMBLE_TRANSITIONS = ['none', 'fade'] as const;
export type AssembleTransition = (typeof ASSEMBLE_TRANSITIONS)[number];
export const ASSEMBLE_TRANSITION_LABEL: Record<AssembleTransition, string> = {
  none: 'Nối thẳng',
  fade: 'Mờ dần sang đoạn sau',
};
/** When a text of an assembled video is shown. */
export const ASSEMBLE_TEXT_WHENS = ['start', 'end', 'whole'] as const;
export type AssembleTextWhen = (typeof ASSEMBLE_TEXT_WHENS)[number];
export const ASSEMBLE_TEXT_WHEN_LABEL: Record<AssembleTextWhen, string> = {
  start: 'Mở đầu video',
  end: 'Cuối video (lời kêu gọi)',
  whole: 'Suốt video',
};
/** `cover` (Sprint 92): on the covered area of the part showing; at the bottom where a part covers nothing. */
export const ASSEMBLE_TEXT_POSITIONS = ['top', 'middle', 'bottom', 'cover'] as const;
export type AssembleTextPosition = (typeof ASSEMBLE_TEXT_POSITIONS)[number];
export const ASSEMBLE_TEXT_POSITION_LABEL: Record<AssembleTextPosition, string> = {
  top: 'Phía trên',
  middle: 'Giữa hình',
  bottom: 'Phía dưới',
  cover: 'Trên vùng che chữ cũ',
};
/** The output name of an analysis job's one picture: the sheet of its scenes. */
export const VIDEO_SCENES = 'scenes' as const;
export const VIDEO_QUALITIES = ['standard', 'high'] as const;
export const VIDEO_QUALITY_LABEL: Record<(typeof VIDEO_QUALITIES)[number], string> = {
  standard: 'Tiêu chuẩn (tệp nhẹ)',
  high: 'Cao (tệp lớn hơn)',
};
export const VOICE_MIXES = ['mix', 'replace'] as const;
export const VOICE_MIX_LABEL: Record<(typeof VOICE_MIXES)[number], string> = {
  mix: 'Trộn với tiếng gốc (tiếng gốc nhỏ lại)',
  replace: 'Thay hẳn tiếng gốc',
};

// ------------------------------------------------------------------------- media.ai.image

/**
 * Media skills (Sprint 52): fixed image operations with typed parameters. An edit plan is a list of
 * them; the worker runs only these, in its locked Media AI container (AI models) or with sharp.
 */
export const IMAGE_SKILLS = ['img.remove_bg', 'img.upscale', 'img.background', 'img.scene', 'img.resize_platform', 'img.layout'] as const;
export type ImageSkill = (typeof IMAGE_SKILLS)[number];
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Màu dạng #RRGGBB');
/** Largest longer side the upscaler takes; bigger images are already large enough. */
export const UPSCALE_MAX_INPUT = 1024;
/** Where the subject stands on a background picture (Sprint 69). */
export const SCENE_POSITIONS = ['bottom', 'center'] as const;
export type ScenePosition = (typeof SCENE_POSITIONS)[number];
export const SCENE_POSITION_LABEL: Record<ScenePosition, string> = {
  bottom: 'Đứng ở phía dưới (như đặt trên bàn)',
  center: 'Ở giữa ảnh',
};
export const BACKDROP_LIMITS = { sizeMinPct: 20, sizeMaxPct: 100, sizeDefaultPct: 70, maxSide: 2160 } as const;
/**
 * Advertising layouts (Sprint 70): where the texts of an advert go on the picture. The texts are
 * typed by a person and drawn from a template; no AI writes or draws them.
 */
export const LAYOUT_TEMPLATES = ['band_bottom', 'band_top', 'shade_bottom'] as const;
export type LayoutTemplate = (typeof LAYOUT_TEMPLATES)[number];
export const LAYOUT_TEMPLATE_LABEL: Record<LayoutTemplate, string> = {
  band_bottom: 'Dải màu ở dưới',
  band_top: 'Dải màu ở trên',
  shade_bottom: 'Chữ trên ảnh, phía dưới tối dần',
};
export const LAYOUT_LIMITS = { headlineMax: 80, subMax: 120, priceMax: 30, ctaMax: 30 } as const;
const layoutText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((t) => t.replace(/\s+/g, ' ').trim());
export const editStepSchema = z.discriminatedUnion('skill', [
  z.object({ skill: z.literal('img.remove_bg'), params: z.object({}).strict().default({}) }).strict(),
  z
    .object({
      skill: z.literal('img.upscale'),
      params: z
        .object({
          scale: z.union([z.literal(2), z.literal(4)]).default(2),
          /** Only when the image's longer side is below this, in pixels. */
          onlyBelow: z.number().int().min(256).max(UPSCALE_MAX_INPUT).default(UPSCALE_MAX_INPUT),
        })
        .strict()
        .default({ scale: 2, onlyBelow: UPSCALE_MAX_INPUT }),
    })
    .strict(),
  z
    .object({
      skill: z.literal('img.background'),
      params: z.object({ color: hexColor.default('#ffffff') }).strict().default({ color: '#ffffff' }),
    })
    .strict(),
  z
    .object({
      /**
       * The subject (its background already removed) placed on a picture of the library, its own
       * pixels kept as they are, with a soft shadow (Sprint 69).
       */
      skill: z.literal('img.scene'),
      params: z
        .object({
          /** The background: an image of the source library. */
          assetId: z.uuid(),
          /** The most of the background's width and height the subject may take, in percent. */
          sizePct: z
            .number()
            .int()
            .min(BACKDROP_LIMITS.sizeMinPct)
            .max(BACKDROP_LIMITS.sizeMaxPct)
            .default(BACKDROP_LIMITS.sizeDefaultPct),
          position: z.enum(SCENE_POSITIONS).default('bottom'),
          shadow: z.boolean().default(true),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      skill: z.literal('img.resize_platform'),
      params: z
        .object({
          preset: z.enum(IMAGE_PRESETS).exclude(['original']),
          fit: z.enum(IMAGE_FITS).default('contain'),
          background: hexColor.default('#ffffff'),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      skill: z.literal('img.layout'),
      params: z
        .object({
          template: z.enum(LAYOUT_TEMPLATES).default('band_bottom'),
          headline: layoutText(LAYOUT_LIMITS.headlineMax).refine((t) => t.length > 0, 'Cần có tiêu đề'),
          sub: layoutText(LAYOUT_LIMITS.subMax).default(''),
          price: layoutText(LAYOUT_LIMITS.priceMax).default(''),
          cta: layoutText(LAYOUT_LIMITS.ctaMax).default(''),
          /** The colour of the band (not used by shade_bottom). */
          color: hexColor.default('#111827'),
          /** The colour of the price and of the call-to-action button. */
          accent: hexColor.default('#f59e0b'),
          /** A logo of the source library, put in the corner away from the texts. */
          logoAssetId: z.uuid().nullable().default(null),
        })
        .strict(),
    })
    .strict(),
]);
export type EditStep = z.output<typeof editStepSchema>;
/** The other images of the library a plan's steps use: backgrounds and logos. */
export type EditStepAsset = { assetId: string; what: 'background' | 'logo' };
export function editStepAssets(steps: readonly EditStep[]): EditStepAsset[] {
  const out: EditStepAsset[] = [];
  for (const s of steps) {
    if (s.skill === 'img.scene') out.push({ assetId: s.params.assetId, what: 'background' });
    if (s.skill === 'img.layout' && s.params.logoAssetId) out.push({ assetId: s.params.logoAssetId, what: 'logo' });
  }
  return out;
}
export type EditStepInput = z.input<typeof editStepSchema>;
export const EDIT_PLAN_MAX_STEPS = 8;
export const editStepsSchema = z
  .array(editStepSchema)
  .min(1, 'Kế hoạch cần ít nhất một bước')
  .max(EDIT_PLAN_MAX_STEPS)
  .superRefine((steps, c) => {
    const seen = new Set<string>();
    steps.forEach((s, i) => {
      if (seen.has(s.skill)) c.addIssue({ code: 'custom', message: 'Mỗi thao tác chỉ dùng một lần', path: [i, 'skill'] });
      seen.add(s.skill);
      if (s.skill === 'img.scene') {
        if (!steps.slice(0, i).some((x) => x.skill === 'img.remove_bg'))
          c.addIssue({ code: 'custom', message: 'Đặt lên ảnh nền cần bước Tách nền trước đó', path: [i, 'skill'] });
        if (steps.some((x) => x.skill === 'img.background'))
          c.addIssue({ code: 'custom', message: 'Chỉ chọn một trong hai: nền màu hoặc ảnh nền', path: [i, 'skill'] });
      }
      // Texts are drawn at the final size, so the layout comes last and only it may follow resizing.
      if (s.skill === 'img.layout' && i !== steps.length - 1)
        c.addIssue({ code: 'custom', message: 'Bố cục quảng cáo phải là bước cuối', path: [i, 'skill'] });
      if (s.skill === 'img.resize_platform' && steps.slice(i + 1).some((x) => x.skill !== 'img.layout'))
        c.addIssue({ code: 'custom', message: 'Đổi cỡ theo nền tảng phải là bước cuối', path: [i, 'skill'] });
    });
  });
/** Longer side of the preview a worker makes before anyone approves the full edit. */
export const EDIT_PREVIEW_MAX_SIDE = 512;

/** Device kinds that may run code.run; the server adds this target to every code job. */
export const CODE_RUNNER_KINDS = ['code_runner'] as const satisfies readonly DeviceKind[];
export const CODE_LANGUAGES = ['python', 'node'] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];
export const CODE_LANGUAGE_LABEL: Record<CodeLanguage, string> = {
  python: 'Python 3.12',
  node: 'Node.js 22',
};
/** Limits of one sandbox run. The worker enforces them; the server checks code size and time. */
export const SANDBOX_LIMITS = {
  codeMaxChars: 50_000,
  stdinMaxChars: 10_000,
  memoryMb: 256,
  cpus: 1,
  pids: 64,
  outputMaxBytes: 32 * 1024,
  maxTimeoutSec: 600,
} as const;

export const WORKER_JOB_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type WorkerJobStatus = (typeof WORKER_JOB_STATUSES)[number];
export const WORKER_JOB_STATUS_LABEL: Record<WorkerJobStatus, string> = {
  queued: 'Đang chờ',
  running: 'Đang chạy',
  completed: 'Xong',
  failed: 'Lỗi',
  cancelled: 'Đã hủy',
};

/** A worker holds a job this long after each report; then it goes back to the queue. */
export const JOB_LEASE_SEC = 60;
/** How often an idle worker asks for work. */
export const JOB_POLL_SEC = 5;
/** Largest result a worker may send back, in bytes of JSON. */
export const JOB_RESULT_MAX_BYTES = 64 * 1024;

const logoLook = z
  .object({
    position: z.enum(LOGO_POSITIONS).default('bottom-right'),
    /** Logo width as a share of the image width. */
    sizePct: z.number().int().min(5).max(40).default(15),
    opacity: z.number().min(0.1).max(1).default(1),
    marginPct: z.number().int().min(0).max(10).default(3),
  })
  .strict();
const logoSchema = logoLook.default({
  position: 'bottom-right',
  sizePct: 15,
  opacity: 1,
  marginPct: 3,
});

const seconds = z.number().min(0).max(MEDIA_LIMITS.videoMaxSec);

/** Most areas of the source picture one video job may cover (Sprint 54; 12 since Sprint 111, was 4). */
export const VIDEO_COVERS_MAX = 12;
/** `erase` (Sprint 102): the text is taken out and the picture filled in from around it. */
export const VIDEO_COVER_MODES = ['blur', 'color', 'erase'] as const;
export const VIDEO_COVER_MODE_LABEL: Record<(typeof VIDEO_COVER_MODES)[number], string> = {
  blur: 'Làm mờ',
  color: 'Phủ màu',
  erase: 'Xóa chữ, vá nền',
};
const pct = z.number().min(0).max(100);
/** Most pieces of one area's text, line by line over time (Sprint 104). */
export const COVER_PIECES_MAX = 60;
/**
 * Where an area's text is while one line of it shows (Sprint 104): an erased area is erased just
 * there and then, so a short line leaves a small patch and no patch shows between lines.
 */
export const coverPieceSchema = z
  .object({
    x: pct,
    y: pct,
    w: z.number().min(0.5).max(100),
    h: z.number().min(0.5).max(100),
    fromSec: seconds.optional(),
    toSec: seconds.optional(),
    /**
     * The colour of the picture around this line while it shows (Sprint 111): a band over the
     * line is filled with it. The area's colour when left out.
     */
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Màu dạng #RRGGBB')
      .optional(),
  })
  .strict();
export type CoverPiece = z.output<typeof coverPieceSchema>;
/**
 * An area of the source picture to hide (old subtitles printed in the video, a watermark), in
 * percent of the picture as shown: blurred or filled with a colour before anything is added.
 */
export const videoCoverSchema = z
  .object({
    x: pct,
    y: pct,
    w: z.number().min(1).max(100),
    h: z.number().min(1).max(100),
    mode: z.enum(VIDEO_COVER_MODES).default('blur'),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Màu dạng #RRGGBB')
      .default('#000000'),
    /**
     * When the old text shows (Sprint 96), in seconds of the source video: the area is covered
     * from `fromSec` (the start when left out) to `toSec` (the end when left out) only.
     */
    fromSec: seconds.optional(),
    toSec: seconds.optional(),
    /**
     * Where the text is line by line (Sprint 104): an erased area is erased only there, and a band
     * (Sprint 111) is laid only there.
     */
    pieces: z.array(coverPieceSchema).max(COVER_PIECES_MAX).optional(),
  })
  .strict()
  .refine((c) => c.x + c.w <= 100.001 && c.y + c.h <= 100.001, {
    message: 'Vùng che phải nằm trong khung hình',
  })
  .refine((c) => c.fromSec === undefined || c.toSec === undefined || c.fromSec < c.toSec, {
    message: 'Vùng che phải bắt đầu trước khi kết thúc',
  });
export type VideoCover = z.output<typeof videoCoverSchema>;

/** A look given to the colours of a video (Sprint 65). */
export const VIDEO_COLORS = ['none', 'vivid', 'warm', 'cool', 'bright', 'mono'] as const;
export type VideoColor = (typeof VIDEO_COLORS)[number];
export const VIDEO_COLOR_LABEL: Record<VideoColor, string> = {
  none: 'Giữ màu gốc',
  vivid: 'Tươi hơn (màu đậm, tương phản nhẹ)',
  warm: 'Ấm hơn (ngả vàng cam)',
  cool: 'Mát hơn (ngả xanh)',
  bright: 'Sáng hơn (cho video quay thiếu sáng)',
  mono: 'Đen trắng',
};

export const mediaVideoObject = z
  .object({
    assetId: z.uuid(),
    logoAssetId: z.uuid().nullable().default(null),
    /** An audio item (e.g. an AI voice-over) to lay over the video. */
    voiceItemId: z.uuid().nullable().default(null),
    /** The voice item's version the job uses (set by MARIS when the job is queued). */
    voiceVersion: z.number().int().min(1).nullable().default(null),
    voiceMix: z.enum(VOICE_MIXES).default('mix'),
    /** Volume of the original sound when mixing, 0 to 1. */
    originalVolume: z.number().min(0).max(1).default(0.25),
    folderId: z.uuid().nullable().default(null),
    presets: z
      .array(z.enum(VIDEO_PRESETS))
      .min(1, 'Chọn ít nhất một tỉ lệ khung hình')
      .max(VIDEO_PRESETS.length)
      .transform((p) => [...new Set(p)]),
    fit: z.enum(IMAGE_FITS).default('cover'),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Màu nền dạng #RRGGBB')
      .default('#000000'),
    logo: logoSchema,
    /** Keep only this part of the video (cắt đoạn); end null means to the end. */
    startSec: seconds.default(0),
    endSec: seconds.nullable().default(null),
    denoise: z.boolean().default(false),
    sharpen: z.boolean().default(false),
    quality: z.enum(VIDEO_QUALITIES).default('standard'),
    /** Also save a cover picture from the frame at this second of the output. */
    coverAtSec: seconds.nullable().default(null),
    /** Subtitles of this video to print on the picture (Sprint 53). */
    subtitleId: z.uuid().nullable().default(null),
    subtitleStyle: subtitleStyleSchema,
    /** Areas of the source picture to blur or fill (Sprint 54), e.g. its old subtitles. */
    covers: z
      .array(videoCoverSchema)
      .max(VIDEO_COVERS_MAX, `Tối đa ${VIDEO_COVERS_MAX} vùng che`)
      .default([]),
    /** Take out the stretches with no sound (Sprint 57); subtitles move with what is kept. */
    cutSilence: z.boolean().default(false),
    /** Steady a shaky picture (Sprint 65); the picture is zoomed in a little to hide the edges. */
    stabilize: z.boolean().default(false),
    /** A look for the colours (Sprint 65). */
    color: z.enum(VIDEO_COLORS).default('none'),
    /**
     * Smart reframe (Sprint 68): when the picture is cropped to fill a frame of another shape,
     * the crop follows the subject instead of staying in the middle.
     */
    reframe: z.boolean().default(false),
    /**
     * Music under the whole output (Sprint 87): an audio of the library, or a video for its sound.
     * It is repeated when shorter than the output and faded out over the last second.
     */
    musicAssetId: z.uuid().nullable().default(null),
    /** Of the levelled music (Sprint 88: the worker brings every file to one loudness first). */
    musicVolume: z.number().min(0).max(1).default(0.35),
    /** Lower the music while the voice-over speaks. */
    duckMusic: z.boolean().default(true),
  })
  .strict();
/**
 * Cutting silence: quieter than `noiseDb` for at least `minSec` is silence; `keepSec` of it stays
 * on each side so speech does not run together; at most `maxParts` parts are kept apart.
 */
export const SILENCE_CUT = { noiseDb: -35, minSec: 0.7, keepSec: 0.15, maxParts: 200 } as const;
/** The end of a cut must come after its start. */
export const endAfterStart = (v: { startSec: number; endSec: number | null }) =>
  v.endSec === null || v.endSec > v.startSec;
/** Subtitles placed on the covered area need an area to cover. */
export const subtitleHasItsCover = (v: {
  subtitleId?: string | null;
  subtitleStyle?: { position?: string };
  covers?: unknown[];
}) => !v.subtitleId || v.subtitleStyle?.position !== 'cover' || (v.covers?.length ?? 0) > 0;
export const SUBTITLE_NEEDS_COVER = {
  message: 'Muốn đặt phụ đề đè lên vùng che thì phải có ít nhất một vùng che',
  path: ['subtitleStyle', 'position'],
};

/** One part of an assembled video: a video of the library, from `startSec` to `endSec` (null: its end). */
export const assembleClipSchema = z
  .object({
    assetId: z.uuid(),
    startSec: seconds.default(0),
    endSec: seconds.nullable().default(null),
    /**
     * Areas of this part's picture to blur or fill before it is fitted to the frame (Sprint 91),
     * e.g. the old subtitles printed in its video: in percent of the video's own picture.
     */
    covers: z
      .array(videoCoverSchema)
      .max(VIDEO_COVERS_MAX, `Tối đa ${VIDEO_COVERS_MAX} vùng che cho mỗi đoạn`)
      .default([]),
    /**
     * Subtitles of this part's video to print over the part (Sprint 93): on its covered area when
     * it has one, at the bottom otherwise.
     */
    subtitleId: z.uuid().nullable().default(null),
    /**
     * A line printed over the whole part (Sprint 110), e.g. the line of the script read over it:
     * placed like a subtitle, on the covered area when the part has one. It replaces `subtitleId`.
     */
    caption: z.string().trim().max(ASSEMBLE_LIMITS.captionMaxChars).optional(),
  })
  .strict()
  .refine(endAfterStart, {
    message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu',
    path: ['endSec'],
  })
  .refine((c) => c.endSec === null || c.endSec - c.startSec >= ASSEMBLE_LIMITS.clipMinSec, {
    message: `Mỗi đoạn dài ít nhất ${ASSEMBLE_LIMITS.clipMinSec} giây`,
    path: ['endSec'],
  });
export type AssembleClip = z.output<typeof assembleClipSchema>;
/** A text printed on an assembled video (Sprint 62): a title at the start, a call to act at the end. */
export const assembleTextSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, 'Chữ không được để trống')
      .max(ASSEMBLE_LIMITS.textMaxChars, `Chữ tối đa ${ASSEMBLE_LIMITS.textMaxChars} ký tự`),
    when: z.enum(ASSEMBLE_TEXT_WHENS).default('start'),
    position: z.enum(ASSEMBLE_TEXT_POSITIONS).default('bottom'),
    /** How long it stays, for `start` and `end`. */
    seconds: z.number().min(1).max(ASSEMBLE_LIMITS.textSecMax).default(3),
  })
  .strict();
export type AssembleText = z.output<typeof assembleTextSchema>;
/**
 * A picture of the library shown still for a few seconds before the first part or after the last
 * (Sprint 103): a cover to open the video, a closing frame with the call to act. Texts shown at the
 * start or the end are printed on it.
 */
export const assembleStillSchema = z
  .object({
    assetId: z.uuid(),
    seconds: z
      .number()
      .min(ASSEMBLE_LIMITS.stillSecMin, `Ảnh hiện ít nhất ${ASSEMBLE_LIMITS.stillSecMin} giây`)
      .max(ASSEMBLE_LIMITS.stillSecMax, `Ảnh hiện tối đa ${ASSEMBLE_LIMITS.stillSecMax} giây`)
      .default(ASSEMBLE_LIMITS.stillSecDefault),
  })
  .strict();
export type AssembleStill = z.output<typeof assembleStillSchema>;
const volume = z.number().min(0).max(1);
/** How texts on an assembled video look unless asked otherwise: white with a black outline. */
export const ASSEMBLE_TEXT_COLOR = '#ffffff';
export const ASSEMBLE_TEXT_OUTLINE = '#000000';
const textHex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Màu dạng #RRGGBB')
  .transform((c) => c.toLowerCase());
export const mediaAssembleObject = z
  .object({
    /** The parts in the order they are shown. */
    clips: z
      .array(assembleClipSchema)
      .min(1, 'Chọn ít nhất một đoạn')
      .max(ASSEMBLE_LIMITS.clipsMax, `Tối đa ${ASSEMBLE_LIMITS.clipsMax} đoạn`),
    /** The frame of the result; `original` is the frame of the first part. */
    preset: z.enum(VIDEO_PRESETS).default('story'),
    fit: z.enum(IMAGE_FITS).default('cover'),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Màu nền dạng #RRGGBB')
      .default('#000000'),
    /** How a part gives way to the next (Sprint 62). */
    transition: z.enum(ASSEMBLE_TRANSITIONS).default('none'),
    /** A still picture before the first part, and one after the last (Sprint 103). */
    intro: assembleStillSchema.nullable().default(null),
    outro: assembleStillSchema.nullable().default(null),
    /** Texts printed on the result (Sprint 62). */
    texts: z
      .array(assembleTextSchema)
      .max(ASSEMBLE_LIMITS.textsMax, `Tối đa ${ASSEMBLE_LIMITS.textsMax} dòng chữ`)
      .default([]),
    /** How loud the parts' own sound is; 0 leaves it out. */
    clipVolume: volume.default(1),
    /** An audio of the library played under the whole video, repeated when it is shorter. */
    musicAssetId: z.uuid().nullable().default(null),
    musicVolume: volume.default(0.2),
    /**
     * A voice-over laid over the whole video (Sprint 63): an audio item of the output library,
     * e.g. a dubbed voice. Cut where the video ends.
     */
    voiceItemId: z.uuid().nullable().default(null),
    /** The version of that item, set by MARIS when the job is queued. */
    voiceVersion: z.number().int().min(1).nullable().default(null),
    voiceVolume: volume.default(1),
    /** Where in the result the voice starts, in seconds (Sprint 64); before it, no voice. */
    voiceStartSec: z.number().min(0).max(ASSEMBLE_LIMITS.totalMaxSec).default(0),
    /** Lower the music while the voice speaks. */
    duckMusic: z.boolean().default(true),
    /** The colour of the texts and subtitles printed on the result, and of their outline (Sprint 94). */
    textColor: textHex.default(ASSEMBLE_TEXT_COLOR),
    textOutline: textHex.default(ASSEMBLE_TEXT_OUTLINE),
    /**
     * Where the lines of the script are printed (Sprint 114, asked by the owner): `fixed` at one
     * place low in the frame for the whole video, in a box of their own, so they do not jump from
     * band to band; `band` (or left out) on the band over the old text of the moment (Sprint 112).
     * Left out rather than defaulted, so a job without it reads as it did for older workers.
     */
    captionAt: z.enum(ASSEMBLE_CAPTION_PLACES).optional(),
    /**
     * The owner's logo, an image of the library laid over the whole video (Sprint 114): in the
     * corner where the source's own logo was covered, as a brand of their own.
     */
    logoAssetId: z.uuid().nullable().optional(),
    logo: logoLook.optional(),
    quality: z.enum(VIDEO_QUALITIES).default('standard'),
    title: z.string().trim().min(1).max(160).nullable().default(null),
    /** Output folder for the new item. */
    folderId: z.uuid().nullable().default(null),
  })
  .strict();

export const workerJobInputSchemas = {
  diagnostics: z.object({}).strict(),
  'ollama.generate': z
    .object({
      model: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._:/-]{1,100}$/, 'Tên model chỉ gồm chữ, số và . _ : / -'),
      prompt: z.string().trim().min(1).max(20_000),
      maxTokens: z.number().int().min(1).max(8192).default(512),
    })
    .strict(),
  'test.wait': z
    .object({
      seconds: z.number().int().min(1).max(600).default(30),
      /** Fail at the end, to try error handling. */
      fail: z.boolean().default(false),
    })
    .strict(),
  'code.run': z
    .object({
      language: z.enum(CODE_LANGUAGES),
      code: z.string().min(1).max(SANDBOX_LIMITS.codeMaxChars),
      stdin: z.string().max(SANDBOX_LIMITS.stdinMaxChars).default(''),
    })
    .strict(),
  'media.image': z
    .object({
      assetId: z.uuid(),
      logoAssetId: z.uuid().nullable().default(null),
      /** Output folder for the new items. */
      folderId: z.uuid().nullable().default(null),
      presets: z
        .array(z.enum(IMAGE_PRESETS))
        .min(1, 'Chọn ít nhất một cỡ ảnh')
        .max(IMAGE_PRESETS.length)
        .transform((p) => [...new Set(p)]),
      fit: z.enum(IMAGE_FITS).default('cover'),
      background: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, 'Màu nền dạng #RRGGBB')
        .default('#ffffff'),
      logo: logoSchema,
      /** Stretch the levels of a dull image (cân chỉnh ánh sáng). */
      autoLevel: z.boolean().default(false),
      sharpen: z.boolean().default(false),
      format: z.enum(IMAGE_FORMATS).default('jpeg'),
      quality: z.number().int().min(50).max(100).default(85),
    })
    .strict(),
  'media.video': mediaVideoObject
    .refine(endAfterStart, {
      message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu',
      path: ['endSec'],
    })
    .refine(subtitleHasItsCover, SUBTITLE_NEEDS_COVER),
  'dev.test': z.object({ runId: z.uuid(), profile: devTestProfileSchema }).strict(),
  'media.ai.image': z
    .object({
      planId: z.uuid(),
      assetId: z.uuid(),
      steps: editStepsSchema,
      format: z.enum(IMAGE_FORMATS),
      /** A small preview (longer side EDIT_PREVIEW_MAX_SIDE, no upscaling) instead of the full image. */
      preview: z.boolean(),
    })
    .strict(),
  'media.transcribe': z
    .object({
      subtitleId: z.uuid(),
      assetId: z.uuid(),
      language: z.enum(TRANSCRIBE_LANGUAGES),
    })
    .strict(),
  'media.find_text': z.object({ assetId: z.uuid() }).strict(),
  'media.analyze': z.object({ assetId: z.uuid() }).strict(),
  'media.assemble': mediaAssembleObject,
} satisfies Record<WorkerJobKind, z.ZodType>;
export type WorkerJobInput<K extends WorkerJobKind> = z.infer<(typeof workerJobInputSchemas)[K]>;

export const createWorkerJobSchema = z.object({
  kind: z.enum(WORKER_JOB_KINDS),
  title: z.string().trim().min(1).max(120).optional(),
  input: z.record(z.string(), z.unknown()).default({}),
  priority: z.number().int().min(-10).max(10).default(0),
  /** Only this device. */
  targetDeviceId: z.uuid().nullable().default(null),
  /** Only these kinds of device; empty means any. */
  targetKinds: z.array(z.enum(DEVICE_KINDS)).max(DEVICE_KINDS.length).default([]),
  needGpu: z.boolean().default(false),
  minFreeRamMb: z.number().int().min(0).max(10_000_000).default(0),
  timeoutSec: z.number().int().min(10).max(86_400).optional(),
  maxAttempts: z.number().int().min(1).max(10).default(3),
});
export type CreateWorkerJob = z.input<typeof createWorkerJobSchema>;

const logLine = z.object({
  level: z.enum(['info', 'warning', 'error']).default('info'),
  message: z.string().trim().min(1).max(1000),
});

/**
 * A worker asking for a job says what this program can do (job kinds and features), as in its
 * heartbeat. MARIS trusts what is said with the claim over what the device last reported: another
 * copy of the worker, older, may run beside this one under the same device key.
 */
export const claimJobSchema = z.object({
  capabilities: z
    .array(z.string().regex(/^[a-z][a-z0-9_.]{1,39}$/))
    .max(WORKER_CAPABILITIES_MAX)
    .optional(),
});
export type ClaimJob = z.input<typeof claimJobSchema>;

export const jobProgressSchema = z.object({
  progress: z.number().int().min(0).max(100).optional(),
  note: z.string().trim().max(200).optional(),
  logs: z.array(logLine).max(20).default([]),
});
export type JobProgress = z.input<typeof jobProgressSchema>;

export const finishJobSchema = z.object({
  status: z.enum(['completed', 'failed', 'cancelled']),
  result: z.unknown().optional(),
  errorCode: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,59}$/)
    .optional(),
  errorMessage: z.string().trim().max(1000).optional(),
  logs: z.array(logLine).max(20).default([]),
});
export type FinishJob = z.input<typeof finishJobSchema>;

/** What a worker gets when it claims a job. */
export interface AgentJob {
  id: string;
  kind: WorkerJobKind;
  input: Record<string, unknown>;
  timeoutSec: number;
  leaseSec: number;
}

export interface ClaimJobResponse {
  job: AgentJob | null;
  pollSec: number;
}

export interface JobProgressResponse {
  /** Stop now: the job was cancelled, moved to another worker, or ran past its time. */
  cancel: boolean;
  leaseSec: number;
}

export interface WorkerJobResponse {
  id: string;
  kind: WorkerJobKind;
  title: string;
  input: Record<string, unknown>;
  status: WorkerJobStatus;
  priority: number;
  targetDeviceId: string | null;
  targetKinds: DeviceKind[];
  needGpu: boolean;
  minFreeRamMb: number;
  timeoutSec: number;
  maxAttempts: number;
  attempts: number;
  deviceId: string | null;
  deviceName: string | null;
  progress: number;
  progressNote: string | null;
  result: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** What a finished code.run job returns. */
export interface CodeRunResult {
  language: CodeLanguage;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
}

/** One finished image or video of a media job, as the worker reports it. */
export interface MediaOutput {
  /** A size, or 'cover' for a video job's cover picture. */
  preset: ImagePreset | typeof VIDEO_COVER;
  itemId: string;
  width: number;
  height: number;
  sizeBytes: number;
  /** Videos: length in seconds. */
  durationSec?: number;
}

/** The answer to a worker that sends one output image. */
export interface MediaOutputResponse {
  itemId: string;
  /** This preset was already saved for the job (a resend); nothing new was made. */
  duplicate: boolean;
}

export interface WorkerJobLogResponse {
  id: string;
  level: 'info' | 'warning' | 'error';
  message: string;
  deviceId: string | null;
  createdAt: string;
}

// ------------------------------------------------------------------ worker features (after Sprint 54)

/**
 * What a worker understands beyond the job kinds, sent with its capabilities. A worker installed
 * before a feature existed does not list it: MARIS then gives it only jobs that do not use the
 * feature, and leaves the feature's fields out of the input it hands over (older workers refuse
 * fields they do not know).
 */
export const WORKER_FEATURES = [
  'media.video.subtitles',
  'media.video.covers',
  'media.video.subtitle_on_cover',
  'media.video.silence_cut',
  'media.video.silence_cut_voice',
  'media.video.stabilize',
  'media.video.color',
  'media.video.reframe',
  'media.video.music',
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
  'media.cover_times',
  'media.cover_erase',
  'media.cover_pieces',
  'media.cover_bands',
  'media.ai.image.scene',
  'media.ai.image.layout',
] as const;
export type WorkerFeature = (typeof WORKER_FEATURES)[number];
export const WORKER_FEATURE_LABEL: Record<WorkerFeature, string> = {
  'media.video.subtitles': 'in phụ đề lên video',
  'media.video.covers': 'che chữ cũ, phụ đề ở giữa hình',
  'media.video.subtitle_on_cover': 'đặt phụ đề đè lên vùng che',
  'media.video.silence_cut': 'cắt khoảng lặng',
  'media.video.silence_cut_voice': 'cắt khoảng lặng khi có giọng đọc',
  'media.video.stabilize': 'chống rung cho video (cần FFmpeg bản đầy đủ, có vid.stab)',
  'media.video.color': 'chỉnh màu video',
  'media.video.reframe': 'cho khung hình bám theo chủ thể',
  'media.video.music': 'lồng nhạc nền vào video',
  'media.assemble.transition': 'làm hiệu ứng chuyển cảnh cho video dựng',
  'media.assemble.texts': 'in chữ lên video dựng',
  'media.assemble.voice': 'lồng giọng đọc vào video dựng',
  'media.assemble.voice_start': 'cho giọng đọc bắt đầu giữa video dựng',
  'media.assemble.covers': 'che chữ cũ trong video dựng',
  'media.assemble.text_on_cover': 'đặt chữ lên vùng che của video dựng',
  'media.assemble.subtitles': 'in phụ đề lên video dựng',
  'media.assemble.text_color': 'đổi màu chữ trên video dựng',
  'media.assemble.stills': 'thêm ảnh mở đầu và ảnh kết cho video dựng',
  'media.assemble.captions': 'in lời của từng đoạn lên video dựng',
  'media.assemble.caption_place': 'in lời cố định một chỗ trên video dựng',
  'media.assemble.logo': 'gắn logo lên video dựng',
  'media.cover_times': 'che chữ cũ đúng lúc chữ hiện',
  'media.cover_erase': 'xóa chữ cũ và vá nền',
  'media.cover_pieces': 'xóa chữ cũ gọn theo từng dòng',
  'media.cover_bands': 'che chữ cũ bằng dải gọn theo từng dòng',
  'media.ai.image.scene': 'đặt sản phẩm lên ảnh nền',
  'media.ai.image.layout': 'đặt chữ quảng cáo lên ảnh',
};

type Loose = Record<string, unknown>;
const usesSubtitles = (i: Loose) => typeof i.subtitleId === 'string';
const usesCovers = (i: Loose) =>
  (Array.isArray(i.covers) && i.covers.length > 0) ||
  (usesSubtitles(i) && (i.subtitleStyle as Loose | undefined)?.position === 'middle');

const usesSubtitleOnCover = (i: Loose) =>
  usesSubtitles(i) && (i.subtitleStyle as Loose | undefined)?.position === 'cover';

/** Some area is covered only while its text shows (Sprint 96). */
const erases = (covers: unknown) =>
  Array.isArray(covers) && covers.some((c) => (c as Loose | null)?.mode === 'erase');
const timed = (covers: unknown) =>
  Array.isArray(covers) &&
  covers.some((c) => {
    const k = c as Loose | null;
    return typeof k?.fromSec === 'number' || typeof k?.toSec === 'number';
  });

const clipsHaveCovers = (i: Loose) =>
  Array.isArray(i.clips) &&
  i.clips.some((c) => {
    const covers = (c as Loose | null)?.covers;
    return Array.isArray(covers) && covers.length > 0;
  });

const clipsHaveSubtitles = (i: Loose) =>
  Array.isArray(i.clips) &&
  i.clips.some((c) => typeof (c as Loose | null)?.subtitleId === 'string');
const clipsHaveCaptions = (i: Loose) =>
  Array.isArray(i.clips) &&
  i.clips.some((c) => {
    const caption = (c as Loose | null)?.caption;
    return typeof caption === 'string' && caption.trim() !== '';
  });
/** Another colour than white on black, for a job that prints anything at all. */
const textColoured = (i: Loose) =>
  ((Array.isArray(i.texts) && i.texts.length > 0) || clipsHaveSubtitles(i) || clipsHaveCaptions(i)) &&
  ((typeof i.textColor === 'string' && i.textColor.toLowerCase() !== ASSEMBLE_TEXT_COLOR) ||
    (typeof i.textOutline === 'string' && i.textOutline.toLowerCase() !== ASSEMBLE_TEXT_OUTLINE));
const textsOnCover = (i: Loose) =>
  Array.isArray(i.texts) && i.texts.some((t) => (t as Loose | null)?.position === 'cover');

/**
 * Areas without their pieces (Sprint 104), for a worker from before: it erases each whole area
 * instead, as it did, rather than refuse the job.
 */
const withoutPieces = (covers: unknown) =>
  Array.isArray(covers)
    ? covers.map((c) => {
        if (!c || typeof c !== 'object' || !('pieces' in c)) return c;
        const { pieces: _pieces, ...rest } = c as Loose;
        return rest;
      })
    : covers;

/**
 * Areas whose pieces have no colour of their own (Sprint 111), for a worker from before: it lays a
 * band over each whole area in the area's colour, as it did, rather than refuse the job.
 */
const withoutPieceColors = (covers: unknown) =>
  Array.isArray(covers)
    ? covers.map((c) => {
        const pieces = (c as Loose | null)?.pieces;
        if (!Array.isArray(pieces)) return c;
        return {
          ...(c as Loose),
          pieces: pieces.map((p) => {
            if (!p || typeof p !== 'object' || !('color' in p)) return p;
            const { color: _color, ...rest } = p as Loose;
            return rest;
          }),
        };
      })
    : covers;

/** Areas a worker from before Sprint 111 takes at most: it refuses a job with more. */
const OLD_COVERS_MAX = 4;
const oldCovers = (covers: unknown) =>
  Array.isArray(covers) ? withoutPieceColors(covers.slice(0, OLD_COVERS_MAX)) : covers;

/** The features a job needs from the worker that runs it. */
export function jobFeatures(kind: string, input: unknown): WorkerFeature[] {
  if (!input || typeof input !== 'object') return [];
  const i = input as Loose;
  const need: WorkerFeature[] = [];
  if (kind === 'media.assemble') {
    if (typeof i.transition === 'string' && i.transition !== 'none')
      need.push('media.assemble.transition');
    if (Array.isArray(i.texts) && i.texts.length > 0) need.push('media.assemble.texts');
    if (typeof i.voiceItemId === 'string') {
      need.push('media.assemble.voice');
      if (typeof i.voiceStartSec === 'number' && i.voiceStartSec > 0)
        need.push('media.assemble.voice_start');
    }
    if (clipsHaveCovers(i)) need.push('media.assemble.covers');
    if (textsOnCover(i)) need.push('media.assemble.text_on_cover');
    if (clipsHaveSubtitles(i)) need.push('media.assemble.subtitles');
    if (clipsHaveCaptions(i)) need.push('media.assemble.captions');
    if (i.captionAt === 'fixed' && clipsHaveCaptions(i)) need.push('media.assemble.caption_place');
    if (typeof i.logoAssetId === 'string') need.push('media.assemble.logo');
    if (textColoured(i)) need.push('media.assemble.text_color');
    if ((i.intro && typeof i.intro === 'object') || (i.outro && typeof i.outro === 'object'))
      need.push('media.assemble.stills');
    if (Array.isArray(i.clips) && i.clips.some((c) => timed((c as Loose | null)?.covers)))
      need.push('media.cover_times');
    if (Array.isArray(i.clips) && i.clips.some((c) => erases((c as Loose | null)?.covers)))
      need.push('media.cover_erase');
    return need;
  }
  if (kind === 'media.ai.image') {
    const uses = (skill: string) =>
      Array.isArray(i.steps) && i.steps.some((s) => (s as Loose | null)?.skill === skill);
    if (uses('img.scene')) need.push('media.ai.image.scene');
    if (uses('img.layout')) need.push('media.ai.image.layout');
    return need;
  }
  if (kind !== 'media.video') return [];
  if (usesSubtitles(i)) need.push('media.video.subtitles');
  if (usesCovers(i)) need.push('media.video.covers');
  if (usesSubtitleOnCover(i)) need.push('media.video.subtitle_on_cover');
  if (i.cutSilence === true) {
    need.push('media.video.silence_cut');
    // With a voice laid over the video, the silences are those of the voice (after Sprint 57).
    if (typeof i.voiceItemId === 'string') need.push('media.video.silence_cut_voice');
  }
  if (i.stabilize === true) need.push('media.video.stabilize');
  if (typeof i.color === 'string' && i.color !== 'none') need.push('media.video.color');
  if (i.reframe === true) need.push('media.video.reframe');
  if (typeof i.musicAssetId === 'string') need.push('media.video.music');
  if (timed(i.covers)) need.push('media.cover_times');
  if (erases(i.covers)) need.push('media.cover_erase');
  return need;
}

/**
 * A job's input as a worker with these capabilities understands it: fields of features it does
 * not list are left out. Only for a job the worker may run (it uses none of those features).
 */
export function jobInputFor(
  kind: string,
  input: unknown,
  capabilities: readonly string[],
): unknown {
  if (!input || typeof input !== 'object') return input;
  if (kind === 'media.assemble') {
    const out = { ...(input as Loose) };
    if (!capabilities.includes('media.assemble.transition')) delete out.transition;
    if (!capabilities.includes('media.assemble.texts')) delete out.texts;
    if (!capabilities.includes('media.assemble.voice')) {
      delete out.voiceItemId;
      delete out.voiceVersion;
      delete out.voiceVolume;
      delete out.duckMusic;
    }
    if (!capabilities.includes('media.assemble.voice_start')) delete out.voiceStartSec;
    if (!capabilities.includes('media.assemble.text_color')) {
      delete out.textColor;
      delete out.textOutline;
    }
    if (!capabilities.includes('media.assemble.stills')) {
      delete out.intro;
      delete out.outro;
    }
    if (!capabilities.includes('media.assemble.caption_place')) delete out.captionAt;
    if (!capabilities.includes('media.assemble.logo')) {
      delete out.logoAssetId;
      delete out.logo;
    }
    // An older worker does not know a part's `covers` or `subtitleId` and would refuse the whole
    // job for either.
    const noCovers = !capabilities.includes('media.assemble.covers');
    const noSubtitles = !capabilities.includes('media.assemble.subtitles');
    const noPieces = !capabilities.includes('media.cover_pieces');
    const noCaptions = !capabilities.includes('media.assemble.captions');
    const noBands = !capabilities.includes('media.cover_bands');
    if ((noCovers || noSubtitles || noPieces || noCaptions || noBands) && Array.isArray(out.clips))
      out.clips = out.clips.map((c) => {
        if (!c || typeof c !== 'object') return c;
        const rest = { ...(c as Loose) };
        if (noCovers) delete rest.covers;
        else if (noPieces) rest.covers = withoutPieces(oldCovers(rest.covers));
        else if (noBands) rest.covers = oldCovers(rest.covers);
        if (noSubtitles) delete rest.subtitleId;
        if (noCaptions) delete rest.caption;
        return rest;
      });
    return out;
  }
  if (kind !== 'media.video') return input;
  const out = { ...(input as Loose) };
  if (!capabilities.includes('media.cover_pieces')) out.covers = withoutPieces(out.covers);
  if (!capabilities.includes('media.cover_bands')) out.covers = oldCovers(out.covers);
  if (!capabilities.includes('media.video.covers')) {
    delete out.covers;
    const style = out.subtitleStyle as Loose | undefined;
    if (style?.position === 'middle') out.subtitleStyle = { ...style, position: 'bottom' };
  }
  if (!capabilities.includes('media.video.silence_cut')) delete out.cutSilence;
  if (!capabilities.includes('media.video.stabilize')) delete out.stabilize;
  if (!capabilities.includes('media.video.color')) delete out.color;
  if (!capabilities.includes('media.video.reframe')) delete out.reframe;
  if (!capabilities.includes('media.video.music')) {
    delete out.musicAssetId;
    delete out.musicVolume;
    delete out.duckMusic;
  }
  if (!capabilities.includes('media.video.subtitles')) {
    delete out.subtitleId;
    delete out.subtitleStyle;
  }
  return out;
}

// ------------------------------------------------------------------ text in a video (Sprint 55)

/** Finding the text printed in a video: frames looked at, their largest side, areas returned. */
export const FIND_TEXT = {
  /** Frames looked at: two a second (Sprint 101), at least `frames` and at most `framesMax`. */
  frames: 24,
  framesMax: 120,
  perSec: 2,
  maxSide: 960,
  areasMax: VIDEO_COVERS_MAX,
} as const;
/**
 * How many frames a text search looks at in a video (Sprint 101): two a second, so a title that
 * shows for a second or two is in a few of them; 24 at least, 120 at most (a video over a minute
 * is looked at more thinly).
 */
export function textFrameCount(durationSec: number): number {
  const n = Math.round((Number.isFinite(durationSec) ? durationSec : 0) * FIND_TEXT.perSec);
  return Math.min(FIND_TEXT.framesMax, Math.max(FIND_TEXT.frames, n));
}
const areaPct = z.number().finite().min(0).max(100);
/** What a media.find_text job returns: areas in percent of the frame, strongest first. */
export const textAreasResultSchema = z.object({
  frames: z.number().int().min(1).max(FIND_TEXT.framesMax),
  areas: z
    .array(
      z.object({
        x: areaPct,
        y: areaPct,
        w: areaPct,
        h: areaPct,
        /** Share of the frames in which the text shows. */
        share: z.number().finite().min(0).max(1),
        /** The colour of the picture around the text, when the worker measured it. */
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        /** The first and the last frame looked at with this text, counted from 0 (Sprint 96). */
        first: z.number().int().min(0).optional(),
        last: z.number().int().min(0).optional(),
        /** When the text shows, in seconds of the video, as the worker worked it out from those. */
        fromSec: z.number().finite().min(0).optional(),
        toSec: z.number().finite().min(0).optional(),
        /**
         * What the reading AI read there, and how sure it was, 0–1 (Sprint 97). Places it read
         * no letters in were dropped by the worker.
         */
        text: z.string().max(200).optional(),
        sure: z.number().finite().min(0).max(1).optional(),
        /**
         * How varied the picture around the text is while it shows (Sprint 102): the spread of
         * its brightness, 0 for a plain colour up to about 128. A plain surround is filled in
         * cleanly when the text is erased.
         */
        busy: z.number().finite().min(0).max(255).optional(),
        /**
         * Where the text is line by line (Sprint 104): the frames it holds still in, its box then,
         * and when that is in seconds, as the worker worked it out.
         */
        pieces: z
          .array(
            z.object({
              x: areaPct,
              y: areaPct,
              w: areaPct,
              h: areaPct,
              first: z.number().int().min(0),
              last: z.number().int().min(0),
              fromSec: z.number().finite().min(0).optional(),
              toSec: z.number().finite().min(0).optional(),
              /** How varied the picture around this line is while it shows (Sprint 105). */
              busy: z.number().finite().min(0).max(255).optional(),
              /** The colour of the picture around this line while it shows (Sprint 111). */
              color: z
                .string()
                .regex(/^#[0-9a-fA-F]{6}$/)
                .optional(),
            }),
          )
          .max(COVER_PIECES_MAX)
          .optional(),
      }),
    )
    .max(16),
});
/**
 * At most this spread of brightness around an area (`busy`), the AI's cleanest way is to erase
 * the text and fill it in from around it; above it, filling it in leaves streaks of what is around
 * (a hand, a product), and a band of the surrounding colour is cleaner (Sprint 102, measured on
 * the owner's video: 38 below a subtitle line filled in cleanly, 71 over a hand did not).
 */
export const COVER_ERASE_BUSY_MAX = 45;
export type TextAreasResult = z.infer<typeof textAreasResultSchema>;

/**
 * The areas a search found, as areas to cover: inside the frame, at most four. An area on a plain
 * surround is erased and filled in (Sprint 102); otherwise one whose surrounding colour is known
 * is filled with it, a plain band the new subtitles read well on, and the others are blurred.
 */
/**
 * When a text seen in frames `first` to `last` of `count` frames taken evenly from a video of
 * `durationSec` shows, in seconds (Sprint 96): half way to the frames without it on either side.
 * A text seen from the first frame starts with the video, one seen to the last ends with it.
 */
export function textAreaSeconds(
  first: number,
  last: number,
  count: number,
  durationSec: number,
): { fromSec?: number; toSec?: number } {
  const step = durationSec / Math.max(1, count);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const out: { fromSec?: number; toSec?: number } = {};
  if (first > 0) out.fromSec = r1(Math.max(0, (first - 0.5) * step));
  if (last < count - 1) out.toSec = r1(Math.min(durationSec, (last + 0.5) * step));
  if (out.fromSec !== undefined && out.toSec !== undefined && out.toSec <= out.fromSec)
    out.toSec = r1(out.fromSec + step);
  return out;
}

/**
 * When one piece of an area's text (Sprint 104) seen in frames `first` to `last` shows, in
 * seconds: from the frame before it to the frame after it, so no part of a line is left between
 * two looks (a line erased a little early or late is not seen; old text left is).
 */
export function textPieceSeconds(
  first: number,
  last: number,
  count: number,
  durationSec: number,
): { fromSec?: number; toSec?: number } {
  const step = durationSec / Math.max(1, count);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    ...(first > 0 ? { fromSec: r2(Math.max(0, (first - 1) * step)) } : {}),
    ...(last < count - 1 ? { toSec: r2(Math.min(durationSec, (last + 1) * step)) } : {}),
  };
}

/**
 * How cleanly old text can be taken out of a scene (Sprint 105): `clean` has none, `easy` has text
 * on a plain surround only (erased and filled in cleanly), `hard` has text over a busy picture
 * (a hand, the product), where erasing leaves streaks.
 */
export const TEXT_LEVELS = ['clean', 'easy', 'hard'] as const;
export type TextLevel = (typeof TEXT_LEVELS)[number];
export const TEXT_LEVEL_LABEL: Record<TextLevel, string> = {
  clean: 'Sạch',
  easy: 'Dễ che',
  hard: 'Khó che',
};
/** A stretch of the video with old text, and whether erasing it there is hard. */
export interface TextSpan {
  fromSec: number;
  /** null: to the end of the video. */
  toSec: number | null;
  hard: boolean;
}

/**
 * When old text shows in the video, line by line where the search says so (Sprint 105). A surround
 * the worker did not measure (a search from before Sprint 102) counts as hard.
 */
export function textSpans(result: TextAreasResult): TextSpan[] {
  const hard = (busy: number | undefined) => busy === undefined || busy > COVER_ERASE_BUSY_MAX;
  const out: TextSpan[] = [];
  for (const a of result.areas)
    if (a.pieces?.length)
      for (const p of a.pieces)
        out.push({ fromSec: p.fromSec ?? 0, toSec: p.toSec ?? null, hard: hard(p.busy ?? a.busy) });
    else out.push({ fromSec: a.fromSec ?? 0, toSec: a.toSec ?? null, hard: hard(a.busy) });
  return out.sort((x, y) => x.fromSec - y.fromSec);
}

/**
 * How cleanly a scene can be used (Sprint 105): the worst text that shows in it. A span counts
 * when it overlaps the scene for 0.3 s, or half its own length (a title that flashes for a moment).
 */
export function sceneTextLevel(
  scene: { start: number; end: number },
  spans: readonly TextSpan[],
): TextLevel {
  let level: TextLevel = 'clean';
  for (const s of spans) {
    const to = s.toSec ?? Infinity;
    const overlap = Math.min(scene.end, to) - Math.max(scene.start, s.fromSec);
    const own = to - s.fromSec;
    if (overlap <= 0 || overlap < Math.min(0.3, own / 2)) continue;
    if (s.hard) return 'hard';
    level = 'easy';
  }
  return level;
}

/**
 * The parts that ticked scenes make (Sprint 106): scenes can be ticked one by one in any order,
 * and each run of ticked scenes next to each other is one part, in time order, `end` null for a
 * run that reaches the end of the video. Numbers outside the scenes are ignored.
 */
export function sceneRuns(
  scenes: readonly { start: number; end: number }[],
  ticked: Iterable<number>,
): { start: number; end: number | null }[] {
  const on = new Set(ticked);
  const out: { start: number; end: number | null }[] = [];
  let from = -1;
  for (let i = 0; i <= scenes.length; i++) {
    const ok = i < scenes.length && on.has(i);
    if (ok && from < 0) from = i;
    if (!ok && from >= 0) {
      out.push({
        start: scenes[from]!.start,
        end: i === scenes.length ? null : scenes[i - 1]!.end,
      });
      from = -1;
    }
  }
  return out;
}

/**
 * The stretches of scenes to keep when only clean and easy scenes are wanted (Sprint 105): each
 * run of scenes next to each other that are not hard to clean is one part, `end` null for a run
 * that reaches the end of the video.
 */
export function cleanSceneRuns(
  scenes: readonly { start: number; end: number }[],
  levels: readonly TextLevel[],
): { start: number; end: number | null }[] {
  return sceneRuns(scenes, easyScenes(levels));
}

/** The numbers of the scenes that are clean or easy to clean (Sprint 106). */
export function easyScenes(levels: readonly TextLevel[]): number[] {
  return levels.flatMap((l, i) => (l === 'hard' ? [] : [i]));
}

export function coversFromTextAreas(result: TextAreasResult): VideoCover[] {
  return foundCovers(result).map((f) => f.cover);
}

/** What was read in each of `coversFromTextAreas`, in the same order: '' where nothing was read. */
export function textsFromTextAreas(result: TextAreasResult): string[] {
  return foundCovers(result).map((f) => f.text);
}

/**
 * How surely text must read to be covered (Sprint 111): text printed over a video is crisp and
 * reads at 0.9 and more, while words on the product or its box, which move and turn with it, read
 * less surely (0.77 on the owner's video) and are part of the picture, not to be hidden.
 */
export const COVER_SURE_MIN = 0.85;

/**
 * Text read less surely than `COVER_SURE_MIN` but surely enough to be worth asking about (Sprint
 * 114, asked by the owner: a title of big bold letters read 0.59 and was left uncovered). Only its
 * lines that stay put a while and are wide enough count: those are text laid over the video, while
 * the parts of the product the search took for letters come and go in a frame or two.
 */
export const MAYBE_TEXT = { sureMin: 0.5, lineMinSec: 1.5, lineMinW: 8 } as const;

/**
 * Text the search is not sure of (Sprint 114), as areas to cover that the person ticks: each is
 * the box of its steady lines, while they show.
 */
export function maybeCoversFromTextAreas(result: TextAreasResult): VideoCover[] {
  return foundCovers(result, true).map((f) => f.cover);
}

/** What was read in each of `maybeCoversFromTextAreas`, in the same order. */
export function maybeTextsFromTextAreas(result: TextAreasResult): string[] {
  return foundCovers(result, true).map((f) => f.text);
}

type FoundArea = TextAreasResult['areas'][number];
/** An area read unsurely, narrowed to its steady lines; null when it has none or is sure. */
function maybeArea(a: FoundArea): FoundArea | null {
  if (a.sure === undefined || a.sure >= COVER_SURE_MIN || a.sure < MAYBE_TEXT.sureMin) return null;
  const lines = (a.pieces ?? []).filter(
    (p) =>
      p.fromSec !== undefined &&
      p.toSec !== undefined &&
      p.toSec - p.fromSec >= MAYBE_TEXT.lineMinSec &&
      p.w >= MAYBE_TEXT.lineMinW,
  );
  if (lines.length === 0) return null;
  const x = Math.min(...lines.map((p) => p.x));
  const y = Math.min(...lines.map((p) => p.y));
  return {
    ...a,
    x,
    y,
    w: Math.max(...lines.map((p) => p.x + p.w)) - x,
    h: Math.max(...lines.map((p) => p.y + p.h)) - y,
    fromSec: Math.min(...lines.map((p) => p.fromSec!)),
    toSec: Math.max(...lines.map((p) => p.toSec!)),
    color: lines.find((p) => p.color)?.color ?? a.color,
    pieces: lines,
  };
}

function foundCovers(
  result: TextAreasResult,
  maybe = false,
): { cover: VideoCover; text: string }[] {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const out: { cover: VideoCover; text: string }[] = [];
  for (const found of result.areas) {
    const a = maybe ? maybeArea(found) : found;
    if (!a) continue;
    if (!maybe && a.sure !== undefined && a.sure < COVER_SURE_MIN) continue;
    const x = Math.min(99, r1(a.x));
    const y = Math.min(99, r1(a.y));
    const w = r1(Math.min(a.w, 100 - x));
    const h = r1(Math.min(a.h, 100 - y));
    if (w < 1 || h < 1) continue;
    const when = {
      ...(a.fromSec !== undefined ? { fromSec: a.fromSec } : {}),
      ...(a.toSec !== undefined ? { toSec: a.toSec } : {}),
    };
    // The cleanest way (Sprint 102): erased on a plain surround, a band of its colour otherwise.
    const plain = a.busy !== undefined && a.busy <= COVER_ERASE_BUSY_MAX;
    // Where the text is line by line (Sprint 104), for erasing just there.
    const pieces = (a.pieces ?? [])
      .map((p) => {
        const px = Math.min(99.5, r1(p.x));
        const py = Math.min(99.5, r1(p.y));
        return {
          x: px,
          y: py,
          w: r1(Math.max(0.5, Math.min(p.w, 100 - px))),
          h: r1(Math.max(0.5, Math.min(p.h, 100 - py))),
          ...(p.fromSec !== undefined ? { fromSec: p.fromSec } : {}),
          ...(p.toSec !== undefined ? { toSec: p.toSec } : {}),
          ...(p.color ? { color: p.color.toLowerCase() } : {}),
        };
      })
      .filter((p) => p.fromSec === undefined || p.toSec === undefined || p.fromSec < p.toSec);
    const lines = pieces.length ? { pieces } : {};
    out.push({
      cover: a.color
        ? {
            x,
            y,
            w,
            h,
            mode: plain ? 'erase' : 'color',
            color: a.color.toLowerCase(),
            ...when,
            ...lines,
          }
        : { x, y, w, h, mode: plain ? 'erase' : 'blur', color: '#000000', ...when, ...lines },
      text: a.text?.trim() ?? '',
    });
    if (out.length === FIND_TEXT.areasMax) break;
  }
  return out;
}

/**
 * Splitting a video into scenes (Sprint 58): a change of picture stronger than `threshold` (0–1)
 * starts a scene; scenes shorter than `minSec` join a neighbour; at most `max` scenes are kept
 * (the shortest join first). The sheet shows one picture per scene, `cols` in a row, each at most
 * `cellSide` on its longer side.
 */
export const SCENE_LIMITS = { threshold: 0.3, minSec: 1, max: 24, cols: 6, cellSide: 320 } as const;
const sceneSec = z.number().finite().min(0).max(24 * 3600);
/** What a media.analyze job returns: the scenes in order, and how the sheet of pictures is laid out. */
export const scenesResultSchema = z
  .object({
    durationSec: sceneSec,
    scenes: z
      .array(z.object({ start: sceneSec, end: sceneSec }).refine((s) => s.end > s.start))
      .min(1)
      .max(SCENE_LIMITS.max),
    sheet: z.object({
      cols: z.number().int().min(1).max(SCENE_LIMITS.cols),
      rows: z.number().int().min(1).max(SCENE_LIMITS.max),
      cellW: z.number().int().min(2).max(SCENE_LIMITS.cellSide),
      cellH: z.number().int().min(2).max(SCENE_LIMITS.cellSide),
    }),
  })
  .refine((r) => r.sheet.cols * r.sheet.rows >= r.scenes.length);
export type ScenesResult = z.infer<typeof scenesResultSchema>;

/**
 * The scenes of a video from the moments its picture changes: scenes shorter than `minSec` join
 * the one before (the first joins the one after), then the shortest join a neighbour until at
 * most `max` are left.
 */
export function scenesFromCuts(
  cuts: readonly number[],
  durationSec: number,
  minSec: number = SCENE_LIMITS.minSec,
  max: number = SCENE_LIMITS.max,
): { start: number; end: number }[] {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const length = r(Math.max(0, durationSec));
  if (length <= 0) return [];
  const at = [...new Set(cuts.map(r).filter((t) => t > 0 && t < length))].sort((a, b) => a - b);
  // Every scene but the first starts at a cut; dropping a cut joins its scene to the one before.
  const starts = [0];
  for (const t of at) if (t - starts[starts.length - 1]! >= minSec) starts.push(t);
  if (starts.length > 1 && length - starts[starts.length - 1]! < minSec) starts.pop();
  const len = (i: number) => (starts[i + 1] ?? length) - starts[i]!;
  while (starts.length > Math.max(1, max)) {
    let shortest = 0;
    for (let i = 1; i < starts.length; i++) if (len(i) < len(shortest)) shortest = i;
    // The first scene joins the one after it; any other joins the one before.
    starts.splice(shortest === 0 ? 1 : shortest, 1);
  }
  return starts.map((start, i) => ({ start, end: starts[i + 1] ?? length }));
}

/** Job kinds added after workers began to say what they can do with each claim. */
const KINDS_SAID_WITH_CLAIM: readonly string[] = [
  'media.find_text',
  'media.analyze',
  'media.assemble',
];

/**
 * What the program that sent a claim can do: of what the device may do (its heartbeat, filtered by
 * MARIS), only what the claim itself lists. A claim that lists nothing comes from an older worker:
 * it knows no feature and none of the kinds added since.
 */
export function claimCapabilities(
  device: readonly string[],
  claimed: readonly string[] | undefined,
): string[] {
  if (claimed) return device.filter((c) => claimed.includes(c));
  return device.filter(
    (c) => !(WORKER_FEATURES as readonly string[]).includes(c) && !KINDS_SAID_WITH_CLAIM.includes(c),
  );
}
