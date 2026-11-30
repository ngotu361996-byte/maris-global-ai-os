import { z } from 'zod';
import type { WorkerJobStatus } from './worker-jobs';
import {
  editStepsSchema,
  IMAGE_FORMATS,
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
export const MODEL_PACKS = ['image-basic'] as const;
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
  'img.resize_platform': {
    label: 'Cỡ theo nền tảng',
    description: 'Đổi về cỡ của nền tảng (vuông 1:1, dọc 4:5, 9:16, ngang 16:9, thumbnail)',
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

export interface EditPlansResponse {
  plans: EditPlanResponse[];
  /** Active workers that can run edit plans (Media AI container and model packs ready). */
  workers: { id: string; name: string; online: boolean }[];
}

/** What a worker sends for a stage of a plan's job. */
export const EDIT_RESULT_STAGES = ['preview', 'final'] as const;
export type EditResultStage = (typeof EDIT_RESULT_STAGES)[number];
