import { z } from 'zod';
import { SUBTITLE_LANGUAGES, type SubtitleLanguage } from './subtitles';
import type { WorkerJobStatus } from './worker-jobs';
import {
  EDIT_PLAN_MAX_STEPS,
  editStepsSchema,
  IMAGE_FITS,
  IMAGE_FORMATS,
  IMAGE_PRESETS,
  type EditStep,
  type EditStepInput,
  type ImageFormat,
  type ImageSkill,
} from './worker-jobs';

/**
 * Image editing with AI (Sprint 52, Media AI Sprint A). An edit plan lists fixed media skills for one
 * image of the content library. MARIS checks the plan and the image's rights; a worker makes a small
 * preview; a person with content.approve approves it; then the worker edits the full image, which
 * becomes a new image item in draft. AI models run on the worker in the locked Media AI container,
 * from model packs whose files are pinned by SHA-256.
 */

/** A model file of a pack: downloaded once by the worker owner and checked against its SHA-256. */
export interface ModelFile {
  /** File name inside the pack folder, read by the Media AI container. */
  name: string;
  url: string;
  sha256: string;
  bytes: number;
  license: string;
  /** Where the license and the model are described. */
  source: string;
}
/** The speech model, pinned to one revision of its repository. */
const WHISPER = 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2/resolve/4df90f75321148c3a29a9e2351b7ddf8f5b115a8';
export const MODEL_PACKS = ['image-basic', 'speech', 'text'] as const;
export type ModelPack = (typeof MODEL_PACKS)[number];
export const MODEL_PACK_INFO: Record<ModelPack, { label: string; description: string; files: ModelFile[] }> = {
  'image-basic': {
    label: 'Ảnh cơ bản',
    description: 'Tách nền (BiRefNet lite, MIT) và phóng to 4 lần (Swin2SR, Apache 2.0). Chạy được trên CPU.',
    files: [
      {
        name: 'birefnet-lite.onnx',
        url: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/main/onnx/model.onnx',
        sha256: '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333',
        bytes: 224_005_088,
        license: 'MIT',
        source: 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX',
      },
      {
        name: 'swin2sr-x4.onnx',
        url: 'https://huggingface.co/Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr/resolve/main/onnx/model.onnx',
        sha256: 'f496dc73dcc01d778b1a12eb4c4038d6b27cd1c0b5bcd4258455ed6d7816c835',
        bytes: 52_772_645,
        license: 'Apache-2.0',
        source: 'https://huggingface.co/caidas/swin2SR-realworld-sr-x4-64-bsrgan-psnr',
      },
    ],
  },
  speech: {
    label: 'Lời nói',
    description:
      'Nhận dạng lời nói thành phụ đề (Whisper large-v3-turbo của OpenAI, bản CTranslate2, MIT). Chạy được trên CPU, khoảng 1,6 GB.',
    files: [
      {
        name: 'model.bin',
        url: `${WHISPER}/model.bin`,
        sha256: 'e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da',
        bytes: 1_617_884_929,
        license: 'MIT',
        source: 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2',
      },
      {
        name: 'config.json',
        url: `${WHISPER}/config.json`,
        sha256: 'b0253ea6c0d3bea6b1e19e91a02acfd3b53f4467362efcb5a3e6b16c9b3a9b7e',
        bytes: 2263,
        license: 'MIT',
        source: 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2',
      },
      {
        name: 'preprocessor_config.json',
        url: `${WHISPER}/preprocessor_config.json`,
        sha256: '7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711',
        bytes: 340,
        license: 'MIT',
        source: 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2',
      },
      {
        name: 'tokenizer.json',
        url: `${WHISPER}/tokenizer.json`,
        sha256: '297b13372ac43916285644fb9687add3cc62ee2a1adb60da3dc25cc94c1871fd',
        bytes: 2_710_337,
        license: 'MIT',
        source: 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2',
      },
      {
        name: 'vocabulary.json',
        url: `${WHISPER}/vocabulary.json`,
        sha256: 'c69260f2ab26d659b7c398f9a2b2b48ed0df16c3b47d7326782fd9cba71690c1',
        bytes: 1_068_114,
        license: 'MIT',
        source: 'https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2',
      },
    ],
  },
  text: {
    label: 'Tìm chữ',
    description:
      'Tìm chữ in sẵn trong hình của video để che đi (bộ tìm chữ PP-OCRv4 của PaddleOCR, Apache 2.0, lấy từ gói rapidocr-onnxruntime trên PyPI). Chạy được trên CPU, khoảng 15 MB.',
    files: [
      {
        // The wheel holds the detector; the Media AI container reads only that file out of it.
        name: 'rapidocr.whl',
        url: 'https://files.pythonhosted.org/packages/ba/12/1e5497183bdbe782dbb91bad1d0d2297dba4d2831b2652657f7517bfc6df/rapidocr_onnxruntime-1.4.4-py3-none-any.whl',
        sha256: '971d7d5f223a7a808662229df1ef69893809d8457d834e6373d3854bc1782cbf',
        bytes: 14_915_192,
        license: 'Apache-2.0',
        source: 'https://pypi.org/project/rapidocr-onnxruntime/1.4.4/',
      },
    ],
  },
};

export const IMAGE_SKILL_INFO: Record<ImageSkill, { label: string; description: string; pack: ModelPack | null }> = {
  'img.remove_bg': {
    label: 'Tách nền',
    description: 'Bỏ nền, giữ chủ thể, ra ảnh nền trong suốt (BiRefNet)',
    pack: 'image-basic',
  },
  'img.upscale': {
    label: 'Phóng to, làm nét',
    description: 'Phóng to 2 hoặc 4 lần ảnh nhỏ (Swin2SR). Bản xem trước không phóng to',
    pack: 'image-basic',
  },
  'img.background': {
    label: 'Nền màu',
    description: 'Đặt nền màu vào chỗ trong suốt, ví dụ nền trắng cho sàn thương mại',
    pack: null,
  },
  'img.scene': {
    label: 'Đặt lên ảnh nền',
    description: 'Đặt chủ thể đã tách nền lên một ảnh nền trong kho, giữ nguyên chủ thể, thêm bóng đổ mềm',
    pack: null,
  },
  'img.resize_platform': {
    label: 'Cỡ theo nền tảng',
    description: 'Đổi về cỡ của nền tảng (vuông 1:1, dọc 4:5, 9:16, ngang 16:9, thumbnail)',
    pack: null,
  },
  'img.layout': {
    label: 'Bố cục quảng cáo',
    description: 'Đặt tiêu đề, giá, lời kêu gọi và logo lên ảnh theo mẫu; chữ do người nhập, không do AI vẽ',
    pack: null,
  },
};

/** Ready-made plans (công thức). */
export const EDIT_RECIPES = ['marketplace_standard', 'transparent_png'] as const;
export type EditRecipe = (typeof EDIT_RECIPES)[number];
export const EDIT_RECIPE_INFO: Record<
  EditRecipe,
  { label: string; description: string; format: ImageFormat; steps: EditStepInput[] }
> = {
  marketplace_standard: {
    label: 'Ảnh sàn thương mại chuẩn',
    description: 'Tách nền, nền trắng, phóng to nếu ảnh nhỏ, vuông 1:1 (1080×1080), JPEG',
    format: 'jpeg',
    steps: [
      { skill: 'img.remove_bg' },
      { skill: 'img.background', params: { color: '#ffffff' } },
      { skill: 'img.upscale', params: { scale: 2, onlyBelow: 1024 } },
      { skill: 'img.resize_platform', params: { preset: 'feed_square', fit: 'contain', background: '#ffffff' } },
    ],
  },
  transparent_png: {
    label: 'Tách nền ra PNG trong suốt',
    description: 'Chỉ tách nền, giữ cỡ gốc, PNG nền trong suốt',
    format: 'png',
    steps: [{ skill: 'img.remove_bg' }],
  },
};

export const createEditPlanSchema = z
  .object({
    /** A ready-made plan, or your own steps (one of the two). */
    recipe: z.enum(EDIT_RECIPES).optional(),
    steps: editStepsSchema.optional(),
    title: z.string().trim().min(1).max(120).optional(),
    format: z.enum(IMAGE_FORMATS).optional(),
    /** Output folder for the edited image. */
    folderId: z.uuid().nullable().default(null),
    /** Only this worker; null lets any worker with the Media AI container take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .strict()
  .refine((v) => (v.recipe ? 1 : 0) + (v.steps ? 1 : 0) === 1, {
    message: 'Chọn một công thức hoặc tự nhập các bước',
    path: ['recipe'],
  });
export type CreateEditPlan = z.input<typeof createEditPlanSchema>;

/**
 * Several plans from one (Sprint 71, skill img.market_variants): the same steps, once per platform
 * size. The size is set just before the advertising layout, so its texts are drawn at each size.
 */
export const EDIT_VARIANT_LIMITS = { min: 2, max: 5 } as const;
const variantPreset = z.enum(IMAGE_PRESETS).exclude(['original']);
export type EditVariantPreset = z.output<typeof variantPreset>;
export const editPlanVariantsSchema = z
  .object({
    steps: editStepsSchema,
    presets: z
      .array(variantPreset)
      .min(EDIT_VARIANT_LIMITS.min, `Chọn ít nhất ${EDIT_VARIANT_LIMITS.min} cỡ ảnh`)
      .max(EDIT_VARIANT_LIMITS.max)
      .refine((p) => new Set(p).size === p.length, 'Mỗi cỡ ảnh chỉ chọn một lần'),
    fit: z.enum(IMAGE_FITS).default('cover'),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Màu dạng #RRGGBB')
      .default('#ffffff'),
    title: z.string().trim().min(1).max(90).optional(),
    format: z.enum(IMAGE_FORMATS).optional(),
    folderId: z.uuid().nullable().default(null),
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .strict()
  .superRefine((v, c) => {
    if (v.steps.some((s) => s.skill === 'img.resize_platform'))
      c.addIssue({ code: 'custom', message: 'Bỏ bước đổi cỡ: mỗi biến thể tự có cỡ của nó', path: ['steps'] });
    else if (v.steps.length >= EDIT_PLAN_MAX_STEPS)
      c.addIssue({ code: 'custom', message: 'Quá nhiều bước để thêm bước đổi cỡ', path: ['steps'] });
  });
export type EditPlanVariants = z.input<typeof editPlanVariantsSchema>;
/** The steps of one variant: the given steps with the platform size put before the layout, or last. */
export function editVariantSteps(
  steps: readonly EditStep[],
  preset: EditVariantPreset,
  fit: (typeof IMAGE_FITS)[number],
  background: string,
): EditStep[] {
  const resize: EditStep = { skill: 'img.resize_platform', params: { preset, fit, background } };
  const last = steps[steps.length - 1];
  return last?.skill === 'img.layout' ? [...steps.slice(0, -1), resize, last] : [...steps, resize];
}

// ---------------------------------------------------------------- image editing by a cloud AI

/**
 * Editing an image by a description (Sprint 72, skill img.edit_prompt, provider capability
 * image.edit): the image and the words go to the company's OpenAI provider, which draws a new
 * image. It costs money for each image, so it goes through the Cost Governor and is recorded with
 * the other AI calls. The result is a new item in draft, tagged as made by AI.
 */
export const IMAGE_EDIT_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const;
export type ImageEditModel = (typeof IMAGE_EDIT_MODELS)[number];
export const IMAGE_EDIT_MODEL_LABEL: Record<ImageEditModel, string> = {
  'gpt-image-2.6-flare': 'Nhanh (dùng hằng ngày)',
  'gpt-image-2.6-sunburst': 'Kỹ (sửa chính xác hơn)',
};
export const IMAGE_EDIT_QUALITIES = ['low', 'medium', 'high'] as const;
export type ImageEditQuality = (typeof IMAGE_EDIT_QUALITIES)[number];
export const IMAGE_EDIT_QUALITY_LABEL: Record<ImageEditQuality, string> = {
  low: 'Thấp (rẻ nhất, để thử)',
  medium: 'Vừa',
  high: 'Cao (đắt nhất)',
};
export const IMAGE_EDIT_SIZES = ['auto', '1024x1024', '1024x1536', '1536x1024'] as const;
export type ImageEditSize = (typeof IMAGE_EDIT_SIZES)[number];
export const IMAGE_EDIT_SIZE_LABEL: Record<ImageEditSize, string> = {
  auto: 'Theo ảnh gốc',
  '1024x1024': 'Vuông 1024×1024',
  '1024x1536': 'Dọc 1024×1536',
  '1536x1024': 'Ngang 1536×1024',
};
export const IMAGE_EDIT_LIMITS = {
  promptMax: 2000,
  /** Largest source image sent to the provider (it is sent inside the request). */
  maxInputMb: 10,
  timeoutSec: 240,
  /** Prices used to record what an edit cost, in USD per million tokens. */
  usdPerMillion: { textIn: 5, imageIn: 8, imageOut: 30 },
} as const;
/** The tag on every item an AI drew. */
export const AI_IMAGE_TAG = 'ai-image';
export const imageEditSchema = z
  .object({
    /** What to change, in words. */
    prompt: z.string().trim().min(3, 'Hãy mô tả cần sửa gì').max(IMAGE_EDIT_LIMITS.promptMax),
    model: z.enum(IMAGE_EDIT_MODELS).default('gpt-image-2.6-flare'),
    quality: z.enum(IMAGE_EDIT_QUALITIES).default('medium'),
    size: z.enum(IMAGE_EDIT_SIZES).default('auto'),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.uuid().nullable().default(null),
  })
  .strict();
export type ImageEditInput = z.input<typeof imageEditSchema>;
/** What the provider says an edit used. */
export interface ImageEditUsage {
  textIn: number;
  imageIn: number;
  imageOut: number;
}
export function imageEditCostUsd(u: ImageEditUsage): number {
  const p = IMAGE_EDIT_LIMITS.usdPerMillion;
  return Math.round(u.textIn * p.textIn + u.imageIn * p.imageIn + u.imageOut * p.imageOut) / 1_000_000;
}
export interface ImageEditResponse {
  itemId: string;
  title: string;
  model: ImageEditModel;
  quality: ImageEditQuality;
  width: number | null;
  height: number | null;
  /** From the tokens the provider reports; null when it reported none. */
  costUsd: number | null;
}

/**
 * Translating the text in an image (Sprint 73, skill img.translate_text): the same paid call as an
 * edit by description, with the words written by the system, so the AI is told to change the text
 * and nothing else. The result is an item in the target language.
 */
export const IMAGE_TRANSLATE_TAG = 'ai-translated';
export const imageTranslateSchema = z
  .object({
    language: z.enum(SUBTITLE_LANGUAGES),
    /** Words to leave as they are: brand and product names, codes. */
    keep: z.string().trim().max(300).default(''),
    model: z.enum(IMAGE_EDIT_MODELS).default('gpt-image-2.6-sunburst'),
    quality: z.enum(IMAGE_EDIT_QUALITIES).default('medium'),
    size: z.enum(IMAGE_EDIT_SIZES).default('auto'),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.uuid().nullable().default(null),
  })
  .strict();
export type ImageTranslateInput = z.input<typeof imageTranslateSchema>;
const TRANSLATE_INTO: Record<SubtitleLanguage, string> = {
  vi: 'Vietnamese (with all diacritics)',
  en: 'English',
  zh: 'Simplified Chinese',
  th: 'Thai',
  id: 'Indonesian',
  ms: 'Malay',
  ko: 'Korean',
  ja: 'Japanese',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
};
/** What the AI is told when it translates the text of an image. */
export function imageTranslatePrompt(language: SubtitleLanguage, keep: string): string {
  return [
    `Translate every piece of text in this image into ${TRANSLATE_INTO[language]}.`,
    'Write natural advertising copy with the same meaning, not a word-for-word translation.',
    'Keep each text in the same place, with the same font style, size, weight, colour and alignment; shrink it slightly only if the translation does not fit.',
    'Keep numbers, prices, units and measurements exactly as they are.',
    'Do not change anything else: the product, logos, people, background, colours, layout and image proportions stay identical.',
    'Do not add any new text, watermark or decoration.',
    ...(keep ? [`Leave these words untranslated, exactly as written: ${keep}`] : []),
  ].join(' ');
}
export interface ImageTranslateResponse extends ImageEditResponse {
  language: SubtitleLanguage;
}

/**
 * Erasing things from an image (Sprint 74, skill img.erase_object): a person marks up to five
 * rectangles; a mask tells the AI to redraw only inside them, so the rest of the image, the
 * product included, is left to the provider to keep as it is.
 */
export const IMAGE_ERASE_TAG = 'ai-erased';
export const IMAGE_ERASE_LIMITS = {
  maxRegions: 5,
  /** Smallest side of a region, as a share of the image's side. */
  minSide: 0.01,
  /** The regions together may cover at most this share of the image. */
  maxCover: 0.6,
  /** Largest image a mask is made for, in pixels. */
  maxPixels: 16_000_000,
} as const;
const share = z.number().min(0).max(1);
/** A rectangle on the image; every number is a share of the image's width or height. */
export const imageRegionSchema = z
  .object({ x: share, y: share, w: share, h: share })
  .strict()
  .refine((r) => r.w >= IMAGE_ERASE_LIMITS.minSide && r.h >= IMAGE_ERASE_LIMITS.minSide, 'Vùng khoanh quá nhỏ')
  .refine((r) => r.x + r.w <= 1.0001 && r.y + r.h <= 1.0001, 'Vùng khoanh vượt ra ngoài ảnh');
export type ImageRegion = z.output<typeof imageRegionSchema>;
export const imageEraseSchema = z
  .object({
    regions: z
      .array(imageRegionSchema)
      .min(1, 'Khoanh ít nhất một vùng')
      .max(IMAGE_ERASE_LIMITS.maxRegions)
      .refine(
        (rs) => rs.reduce((n, r) => n + r.w * r.h, 0) <= IMAGE_ERASE_LIMITS.maxCover,
        'Các vùng khoanh chiếm quá nhiều ảnh: hãy khoanh sát vật cần xóa',
      ),
    /** What is to be erased, in a few words; it helps the AI. */
    what: z.string().trim().max(200).default(''),
    model: z.enum(IMAGE_EDIT_MODELS).default('gpt-image-2.6-sunburst'),
    quality: z.enum(IMAGE_EDIT_QUALITIES).default('medium'),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.uuid().nullable().default(null),
  })
  .strict();
export type ImageEraseInput = z.input<typeof imageEraseSchema>;
/** What the AI is told when it erases what is inside the mask. */
export function imageErasePrompt(what: string): string {
  return [
    what
      ? `Remove this from the masked area: ${what}.`
      : 'Remove the objects, text or marks inside the masked area.',
    'Fill the masked area with the surrounding background so it looks natural and untouched, matching texture, light and colour.',
    'Do not add anything new. Do not change anything outside the masked area: the product, logos, text, people, colours and layout stay identical.',
  ].join(' ');
}

export const decideEditPlanSchema = z.object({ note: z.string().trim().max(2000).default('') }).strict();
export type DecideEditPlan = z.input<typeof decideEditPlanSchema>;

export const EDIT_PLAN_STATUSES = ['previewing', 'ready', 'approved', 'done', 'rejected'] as const;
export type EditPlanStatus = (typeof EDIT_PLAN_STATUSES)[number];
export const EDIT_PLAN_STATUS_LABEL: Record<EditPlanStatus, string> = {
  previewing: 'Đang làm bản xem trước',
  ready: 'Chờ duyệt',
  approved: 'Đã duyệt, đang sửa ảnh',
  done: 'Xong',
  rejected: 'Từ chối',
};

export interface EditPlanJob {
  id: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  deviceName: string | null;
  errorMessage: string | null;
}

export interface EditPlanResponse {
  id: string;
  assetId: string;
  title: string;
  recipe: EditRecipe | null;
  steps: EditStep[];
  format: ImageFormat;
  status: EditPlanStatus;
  /** The preview image is ready to view (GET /content/edit-plans/:id/preview). */
  preview: { width: number; height: number } | null;
  previewJob: EditPlanJob | null;
  job: EditPlanJob | null;
  /** The edited image, a new item in draft. */
  item: { id: string; title: string; status: string } | null;
  folderId: string | null;
  createdByName: string;
  createdAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string;
}

/** The plans made in one go, one per size. */
export interface EditPlanVariantsResponse {
  plans: EditPlanResponse[];
}

export interface EditPlansResponse {
  plans: EditPlanResponse[];
  /** Active workers that can run edit plans (Media AI container and model packs ready). */
  workers: { id: string; name: string; online: boolean }[];
}

/** What a worker sends for a stage of a plan's job. */
export const EDIT_RESULT_STAGES = ['preview', 'final'] as const;
export type EditResultStage = (typeof EDIT_RESULT_STAGES)[number];

/**
 * Relighting an image (Sprint 75, skill img.relight): the same paid call as an edit by description,
 * with the words written by the system from a kind of light and where it comes from, so the AI is
 * told to change light and shadows and nothing else. Meant for a product placed on a new background.
 */
export const IMAGE_RELIGHT_TAG = 'ai-relit';
export const IMAGE_LIGHTS = ['match_scene', 'studio_soft', 'daylight', 'warm_sunset', 'dramatic'] as const;
export type ImageLight = (typeof IMAGE_LIGHTS)[number];
export const IMAGE_LIGHT_LABEL: Record<ImageLight, string> = {
  match_scene: 'Khớp với ánh sáng của nền',
  studio_soft: 'Ánh sáng studio dịu',
  daylight: 'Ánh sáng ban ngày',
  warm_sunset: 'Nắng chiều ấm',
  dramatic: 'Tương phản mạnh',
};
export const IMAGE_LIGHT_FROM = ['auto', 'left', 'right', 'top', 'front', 'back'] as const;
export type ImageLightFrom = (typeof IMAGE_LIGHT_FROM)[number];
export const IMAGE_LIGHT_FROM_LABEL: Record<ImageLightFrom, string> = {
  auto: 'Để AI tự chọn',
  left: 'Từ bên trái',
  right: 'Từ bên phải',
  top: 'Từ trên xuống',
  front: 'Từ phía trước',
  back: 'Từ phía sau (viền sáng)',
};
export const imageRelightSchema = z
  .object({
    light: z.enum(IMAGE_LIGHTS).default('match_scene'),
    from: z.enum(IMAGE_LIGHT_FROM).default('auto'),
    model: z.enum(IMAGE_EDIT_MODELS).default('gpt-image-2.6-sunburst'),
    quality: z.enum(IMAGE_EDIT_QUALITIES).default('medium'),
    size: z.enum(IMAGE_EDIT_SIZES).default('auto'),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.uuid().nullable().default(null),
  })
  .strict();
export type ImageRelightInput = z.input<typeof imageRelightSchema>;
const LIGHT_PROMPT: Record<ImageLight, string> = {
  match_scene:
    'Relight the main product so it matches the light of the background it stands on: the same light direction, colour temperature, brightness and contrast as the scene.',
  studio_soft:
    'Relight the image with soft, even studio light, as from a large softbox: gentle highlights and soft shadows.',
  daylight: 'Relight the image with clean, neutral daylight, as beside a large window.',
  warm_sunset: 'Relight the image with warm, low golden-hour sunlight and long soft shadows.',
  dramatic:
    'Relight the image with strong, contrasty directional light: bright highlights and deep shadows.',
};
const LIGHT_FROM_PROMPT: Record<Exclude<ImageLightFrom, 'auto'>, string> = {
  left: 'The main light comes from the left.',
  right: 'The main light comes from the right.',
  top: 'The main light comes from above.',
  front: 'The main light comes from the front, from the camera side.',
  back: 'The main light comes from behind the product, giving it a bright rim.',
};
/** What the AI is told when it relights an image. */
export function imageRelightPrompt(light: ImageLight, from: ImageLightFrom): string {
  return [
    LIGHT_PROMPT[light],
    ...(from === 'auto' ? [] : [LIGHT_FROM_PROMPT[from]]),
    'Adjust only the soft shadow the product already casts so it agrees with the light. Do not add a reflection, mirror image, glow, colour cast or coloured streak of the product on the background, and never repeat the product or its text anywhere.',
    'Change only light, shadows and highlights. The product keeps its exact shape, proportions, material, own colours, labels, logos and text; the background, layout, framing and image proportions stay identical.',
    'Do not add any object, text, watermark or decoration.',
  ].join(' ');
}
export interface ImageRelightResponse extends ImageEditResponse {
  light: ImageLight;
  from: ImageLightFrom;
}

/**
 * Comparing an image item with the image it was made from (Sprint 76, skill qa.visual): an AI that
 * looks at pictures is shown both and lists what changed that a reviewer must see: the product,
 * text, logos, people, drawing faults. Its findings are warnings beside the automatic quality
 * checks; a person still decides.
 */
export const VISUAL_VERDICTS = ['same', 'minor', 'changed'] as const;
export type VisualVerdict = (typeof VISUAL_VERDICTS)[number];
export const VISUAL_VERDICT_LABEL: Record<VisualVerdict, string> = {
  same: 'Giống ảnh gốc ở những chỗ cần giữ',
  minor: 'Có khác biệt nhỏ',
  changed: 'Có thay đổi cần xem kỹ',
};
export const VISUAL_FINDING_KINDS = [
  'product',
  'text',
  'logo',
  'person',
  'artifact',
  'caption',
  'other',
] as const;
export type VisualFindingKind = (typeof VISUAL_FINDING_KINDS)[number];
export const VISUAL_FINDING_LABEL: Record<VisualFindingKind, string> = {
  product: 'Sản phẩm',
  text: 'Chữ',
  logo: 'Logo',
  person: 'Người',
  artifact: 'Lỗi hình',
  caption: 'Lời mới',
  other: 'Khác',
};
export const VISUAL_CHECK_LIMITS = {
  /** Largest image sent to the AI, each of the two. */
  maxImageMb: 10,
  maxFindings: 10,
  noteMax: 300,
  summaryMax: 500,
  timeoutSec: 120,
} as const;
export interface VisualFinding {
  kind: VisualFindingKind;
  note: string;
}
/**
 * What the AI looked at (Sprint 116): `source` compares the item with the image it was made from;
 * `assembled` checks a video assembled from other videos on its own, for old text left over,
 * covers that look bad, and the new lines and logo.
 */
export type VisualCheckMode = 'source' | 'assembled';
export interface VisualCheckResponse {
  /** The version of the item that was compared. */
  version: number;
  mode: VisualCheckMode;
  /** The image compared with, or for an assembled video the first of its videos. */
  sourceAssetId: string;
  verdict: VisualVerdict;
  findings: VisualFinding[];
  summary: string;
  model: string;
  checkedAt: string;
}
/** What the AI is told when it compares an image with its source. */
export const VISUAL_CHECK_RULES =
  'Bạn là người kiểm định hình ảnh quảng cáo. Bạn nhận hai ảnh: ảnh thứ nhất là ẢNH GỐC, ảnh thứ hai là ẢNH MỚI được làm ra từ ảnh gốc (có thể do AI vẽ lại). Hãy so hai ảnh lần lượt từng vùng: sản phẩm, chữ và nhãn, logo, người, nền, bốn góc và các mép ảnh. Nêu những khác biệt mà người duyệt cần biết trước khi đăng: sản phẩm bị đổi hình dáng, màu, chất liệu, chi tiết hoặc số lượng; chữ, số, giá bị đổi, sai chính tả, mất dấu tiếng Việt hoặc bị méo; logo, nhãn hiệu bị đổi, mất hoặc xuất hiện logo lạ; người hoặc khuôn mặt bị thêm, bớt hoặc biến dạng; lỗi hình do AI: vệt màu, đốm, vùng loang hoặc vật lạ có trong ảnh mới mà không có trong ảnh gốc, tay thừa ngón, vật méo, vệt nhòe, mép cắt lộ, bóng phản chiếu hoặc “bóng ma” lặp lại sản phẩm hay chữ của sản phẩm trên nền (kể cả khi ghi chú nói đã chỉnh ánh sáng). Soi kỹ những vệt và đốm màu nhỏ, kể cả ở nền và sát mép ảnh. Mỗi ý phải cụ thể: nói rõ vật gì hoặc chữ gì, nằm ở đâu trong ảnh, trong ảnh gốc ra sao và trong ảnh mới ra sao (ví dụ: “Có một vệt đỏ dọc ở mép phải, cạnh nắp chai, ảnh gốc không có”). Không viết chung chung kiểu “có sự thay đổi”, “có khác biệt”. Chỉ nêu điều nhìn thấy rõ, không đoán. Thay đổi đúng theo ghi chú của người làm (ví dụ đổi nền, đổi ánh sáng, dịch chữ, xóa vật thừa) không phải là lỗi, không cần nêu; nhưng thứ mới xuất hiện ngoài ghi chú đó thì phải nêu. Viết tiếng Việt, mỗi ý một câu ngắn. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';
/** The request sent with the two images. */
export function visualCheckPrompt(note: string): string {
  return `${note ? `Ghi chú của người làm về ảnh mới: ${note.slice(0, 600)}\n` : ''}Trả lời đúng dạng: {"verdict": "same" | "minor" | "changed", "findings": [{"kind": "product" | "text" | "logo" | "person" | "artifact" | "other", "note": "khác biệt ở đâu"}], "summary": "một câu kết luận"}. "same": không có khác biệt nào cần nêu, "findings" để rỗng. "minor": chỉ khác biệt nhỏ, khó nhận ra. "changed": có khác biệt người xem nhận ra. Tối đa ${VISUAL_CHECK_LIMITS.maxFindings} ý, ý quan trọng nhất trước.`;
}
/**
 * The AI's answer as findings: the first JSON object in it. Throws with a reason a person can read
 * when the answer cannot be used.
 */
export function parseVisualCheck(answer: string): {
  verdict: VisualVerdict;
  findings: VisualFinding[];
  summary: string;
} {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const o = raw as { verdict?: unknown; findings?: unknown; summary?: unknown };
  if (!VISUAL_VERDICTS.includes(o.verdict as VisualVerdict))
    throw new Error('AI không cho biết kết luận');
  if (!Array.isArray(o.findings)) throw new Error('AI không trả về danh sách khác biệt');
  const tidy = (t: unknown, max: number) =>
    typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const findings = (o.findings as { kind?: unknown; note?: unknown }[])
    .map((f) => ({
      kind: VISUAL_FINDING_KINDS.includes(f?.kind as VisualFindingKind)
        ? (f.kind as VisualFindingKind)
        : ('other' as const),
      note: tidy(f?.note, VISUAL_CHECK_LIMITS.noteMax),
    }))
    .filter((f) => f.note)
    .slice(0, VISUAL_CHECK_LIMITS.maxFindings);
  let verdict = o.verdict as VisualVerdict;
  // An answer that says "same" and lists differences is read as the differences say.
  if (verdict === 'same' && findings.length) verdict = 'minor';
  return { verdict, findings, summary: tidy(o.summary, VISUAL_CHECK_LIMITS.summaryMax) };
}

/**
 * A new background drawn by AI (Sprint 79, skill img.replace_bg by description): a person marks
 * one rectangle around the product and describes the scene. A mask keeps the rectangle and opens
 * everything else, so the AI is told to draw only around the product.
 */
export const IMAGE_BACKGROUND_TAG = 'ai-background';
export const IMAGE_BACKGROUND_LIMITS = {
  sceneMin: 3,
  sceneMax: 500,
  /** The kept rectangle covers at least and at most this share of the image. */
  minKeep: 0.02,
  maxKeep: 0.9,
} as const;
export const imageBackgroundSchema = z
  .object({
    /** The rectangle around the product: what is inside stays as it is. */
    keep: imageRegionSchema.refine(
      (r) =>
        r.w * r.h >= IMAGE_BACKGROUND_LIMITS.minKeep && r.w * r.h <= IMAGE_BACKGROUND_LIMITS.maxKeep,
      'Vùng giữ lại phải ôm sản phẩm: không quá nhỏ và không phủ gần hết ảnh',
    ),
    /** The scene to draw around the product, in the person's words. */
    scene: z
      .string()
      .trim()
      .min(IMAGE_BACKGROUND_LIMITS.sceneMin, 'Hãy tả cảnh nền cần vẽ')
      .max(IMAGE_BACKGROUND_LIMITS.sceneMax),
    model: z.enum(IMAGE_EDIT_MODELS).default('gpt-image-2.6-sunburst'),
    quality: z.enum(IMAGE_EDIT_QUALITIES).default('medium'),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.uuid().nullable().default(null),
  })
  .strict();
export type ImageBackgroundInput = z.input<typeof imageBackgroundSchema>;
/** What the AI is told when it draws a new background around the kept rectangle. */
export function imageBackgroundPrompt(scene: string): string {
  return [
    `Replace the background of this product photo. New scene: ${scene}.`,
    'The mask protects the product: do not change anything inside the protected area. The product keeps its exact shape, size, position, colours, text, labels and logos.',
    'Draw the new scene only in the open area around it, and remove what is left of the old background there, so the product sits naturally in the new scene.',
    'Match the direction and colour of the light to the product, and add a soft, natural contact shadow under it.',
    'Do not add text, logos, watermarks, people or other products.',
  ].join(' ');
}
