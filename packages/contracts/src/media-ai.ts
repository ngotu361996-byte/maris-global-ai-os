import { z } from 'zod';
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
