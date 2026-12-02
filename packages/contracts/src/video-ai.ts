import { z } from 'zod';

/**
 * A cloud AI makes a short video from an image of the library (Sprint 77, skill vid.image_to_video,
 * Kling API). Each run is paid to Kling by the second, so the form shows the estimate first.
 */
export const VIDEO_GEN_MODELS = ['kling-4.0-flash', 'kling-4.0'] as const;
export type VideoGenModel = (typeof VIDEO_GEN_MODELS)[number];
export const VIDEO_GEN_MODEL_LABEL: Record<VideoGenModel, string> = {
  'kling-4.0-flash': 'Kling 4.0 Flash (nhanh, rẻ hơn, chỉ 720p)',
  'kling-4.0': 'Kling 4.0 (đẹp hơn, đắt hơn)',
};
export const VIDEO_GEN_RESOLUTIONS = ['720p', '1080p'] as const;
export type VideoGenResolution = (typeof VIDEO_GEN_RESOLUTIONS)[number];
/**
 * USD for one second of video, from Kling's price list (kling.ai/document-api/pricing/base/video,
 * read 2026-12-02). A model without a price for a resolution cannot make it.
 */
export const VIDEO_GEN_USD_PER_SEC: Record<
  VideoGenModel,
  Partial<Record<VideoGenResolution, number>>
> = {
  'kling-4.0-flash': { '720p': 0.094 },
  'kling-4.0': { '720p': 0.157, '1080p': 0.235 },
};
export const VIDEO_GEN_LIMITS = {
  minSec: 3,
  maxSec: 15,
  defaultSec: 5,
  promptMax: 2000,
  /** The image travels inside the request as text, so it is kept small. */
  maxInputMb: 10,
  minSidePx: 300,
  /** Kling takes images from 2:5 to 5:2. */
  minAspect: 0.4,
  maxAspect: 2.5,
  maxOutputMb: 300,
  createTimeoutSec: 60,
  downloadTimeoutSec: 180,
  /** How often the page asks whether the video is ready. */
  pollSec: 15,
  listMax: 20,
} as const;
/** The name of the Secret Vault entry that holds the Kling API key. */
export const KLING_SECRET_NAME = 'kling.api_key';
export const AI_VIDEO_TAG = 'ai-video';

export function videoGenCostUsd(
  model: VideoGenModel,
  resolution: VideoGenResolution,
  seconds: number,
): number | null {
  const rate = VIDEO_GEN_USD_PER_SEC[model][resolution];
  return rate === undefined ? null : Math.round(rate * seconds * 1000) / 1000;
}

export const videoGenSchema = z
  .object({
    prompt: z.string().trim().min(3).max(VIDEO_GEN_LIMITS.promptMax),
    model: z.enum(VIDEO_GEN_MODELS).default('kling-4.0-flash'),
    resolution: z.enum(VIDEO_GEN_RESOLUTIONS).default('720p'),
    durationSec: z
      .number()
      .int()
      .min(VIDEO_GEN_LIMITS.minSec)
      .max(VIDEO_GEN_LIMITS.maxSec)
      .default(VIDEO_GEN_LIMITS.defaultSec),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    folderId: z.string().uuid().nullable().default(null),
  })
  .strict()
  .refine((b) => VIDEO_GEN_USD_PER_SEC[b.model][b.resolution] !== undefined, {
    message: 'Kiểu AI này không làm được độ phân giải đã chọn',
    path: ['resolution'],
  });
export type VideoGenInput = z.input<typeof videoGenSchema>;

export const VIDEO_GEN_STATUSES = ['submitted', 'processing', 'succeeded', 'failed'] as const;
export type VideoGenStatus = (typeof VIDEO_GEN_STATUSES)[number];
export const VIDEO_GEN_STATUS_LABEL: Record<VideoGenStatus, string> = {
  submitted: 'Đã gửi, đang chờ',
  processing: 'AI đang làm video',
  succeeded: 'Đã xong',
  failed: 'Không thành công',
};

export interface VideoGenResponse {
  id: string;
  assetId: string;
  model: VideoGenModel;
  resolution: VideoGenResolution;
  durationSec: number;
  prompt: string;
  status: VideoGenStatus;
  /** Why it failed, in the provider's words. */
  message: string | null;
  /** The draft item that holds the video, once it is ready. */
  itemId: string | null;
  /** The estimate while it runs; what Kling billed for once it is done. */
  costUsd: number | null;
  createdAt: string;
  updatedAt: string;
}
export interface VideoGensResponse {
  /** False until the Kling API key is in the Secret Vault. */
  ready: boolean;
  runs: VideoGenResponse[];
}
