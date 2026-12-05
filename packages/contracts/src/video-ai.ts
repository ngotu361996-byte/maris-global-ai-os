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
/**
 * The models that also take an image to end the video on (Sprint 81). Kling's pages (read
 * 2026-12-02): 4.0 takes first_frame and last_frame, 4.0 Flash "supports first-frame-to-video
 * generation only".
 */
export const VIDEO_GEN_END_FRAME_MODELS: readonly VideoGenModel[] = ['kling-4.0'];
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
    /** Another image of the library the video should end on (Sprint 81). */
    endAssetId: z.string().uuid().nullable().default(null),
  })
  .strict()
  .refine((b) => VIDEO_GEN_USD_PER_SEC[b.model][b.resolution] !== undefined, {
    message: 'Kiểu AI này không làm được độ phân giải đã chọn',
    path: ['resolution'],
  })
  .refine((b) => !b.endAssetId || VIDEO_GEN_END_FRAME_MODELS.includes(b.model), {
    message: 'Kiểu AI này không nhận ảnh kết thúc, hãy chọn Kling 4.0',
    path: ['endAssetId'],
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
  /** The image the video was asked to end on, when one was given. */
  endAssetId: string | null;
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

// ------------------------------------------------------------ qa.visual for a video (Sprint 78)
/**
 * An AI compares a video item with the image it was made from. It is shown the image and one
 * sheet of frames of the video, taken by the reviewer's browser at evenly spaced moments.
 */
export const VIDEO_CHECK_LIMITS = {
  frames: 6,
  maxFrames: 12,
  cols: 3,
  /** The longer side of one frame on the sheet. */
  cellSide: 512,
  maxSheetMb: 3,
  minSidePx: 64,
} as const;
/** The moments of the frames, in seconds, as the page sends them: "0.4,1.2,2". */
export const videoCheckTimesSchema = z
  .string()
  .regex(/^\d+(\.\d{1,3})?(,\d+(\.\d{1,3})?)*$/)
  .transform((s) => s.split(',').map(Number))
  .refine(
    (t) =>
      t.length >= 1 &&
      t.length <= VIDEO_CHECK_LIMITS.maxFrames &&
      t.every((x, i) => x <= 24 * 3600 && (i === 0 || x > t[i - 1]!)),
    { message: 'Thời điểm các khung hình phải tăng dần' },
  );
/** What the AI is told when it compares a video with its source image. */
export const VISUAL_VIDEO_RULES =
  'Bạn là người kiểm định video quảng cáo. Bạn nhận hai ảnh: ảnh thứ nhất là ẢNH GỐC; ảnh thứ hai là BẢNG KHUNG HÌNH lấy từ một video được làm ra từ ảnh gốc (thường do AI làm). Các khung xếp từ trái sang phải, từ trên xuống dưới theo thời gian; góc trên bên trái mỗi khung ghi số thứ tự và giây. Video được phép có chuyển động: vật di chuyển, nước gợn, ánh sáng đổi, máy quay lia hay phóng; đó không phải lỗi. Hãy xem lần lượt từng khung và nêu những điều người duyệt cần biết trước khi đăng: sản phẩm bị biến dạng, đổi màu, đổi chất liệu, mất hoặc thêm chi tiết, đổi số lượng so với ảnh gốc; chữ, số, giá, nhãn trên sản phẩm bị đổi, méo, nhòe thành ký tự vô nghĩa hoặc biến mất; logo, nhãn hiệu bị đổi, mất hoặc xuất hiện logo lạ; người, tay, khuôn mặt, con vật bị biến dạng hoặc hiện ra rồi biến mất vô lý; lỗi hình do AI: vật lạ, vệt màu, vùng nhòe, vật tan chảy, bóng ma lặp lại sản phẩm. Mỗi ý phải cụ thể: nói rõ vật gì hoặc chữ gì, ở khung số mấy (giây thứ mấy), trong ảnh gốc ra sao và trong khung đó ra sao. Không viết chung chung kiểu “có sự thay đổi”. Chỉ nêu điều nhìn thấy rõ, không đoán. Điều đúng theo ghi chú của người làm (ví dụ cá bơi quanh, nước gợn sóng) không phải là lỗi. Bạn chỉ thấy vài khung hình, không thấy cả video, nên không kết luận về những giây không có trong bảng. Viết tiếng Việt, mỗi ý một câu ngắn. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';
/** The request sent with the image and the sheet of frames. */
export function visualVideoPrompt(note: string, times: readonly number[]): string {
  const at = times.map((t, i) => `khung ${i + 1} ở giây ${t}`).join(', ');
  return `${note ? `Ghi chú của người làm về video: ${note.slice(0, 600)}\n` : ''}Bảng có ${times.length} khung, ${VIDEO_CHECK_LIMITS.cols} khung mỗi hàng: ${at}.\nTrả lời đúng dạng: {"verdict": "same" | "minor" | "changed", "findings": [{"kind": "product" | "text" | "logo" | "person" | "artifact" | "other", "note": "khác biệt ở đâu, khung nào"}], "summary": "một câu kết luận"}. "same": sản phẩm, chữ và logo giữ đúng trong mọi khung, "findings" để rỗng. "minor": chỉ khác biệt nhỏ, khó nhận ra. "changed": có khác biệt người xem nhận ra. Tối đa 10 ý, ý quan trọng nhất trước.`;
}

// ------------------------------------------------- AI review of the areas to cover (Sprint 98)
/**
 * An AI that looks at pictures decides which of the areas the text search found are old text to
 * cover (subtitles, captions, titles, watermarks laid over the video) and which are text that
 * belongs to the scene (printed on a product, a sign, a label) and should stay visible. The
 * browser, which plays the video, takes one frame for each area while its text shows, outlines
 * the area and numbers it; the AI is shown that one sheet.
 */
export const COVER_REVIEW_LIMITS = {
  /** At most this many areas, as many as a video may be covered in (`VIDEO_COVERS_MAX`). */
  areasMax: 12,
  cols: 2,
  /** The longer side of one frame on the sheet. */
  cellSide: 512,
  maxSheetMb: 3,
  minSidePx: 64,
  textMax: 200,
  reasonMax: 200,
} as const;
/** The areas shown, in the order of their numbers on the sheet, as the page sends them (JSON). */
export const coverReviewQuerySchema = z
  .object({
    areas: z
      .string()
      .max(4000)
      .transform((s, ctx) => {
        try {
          return JSON.parse(s) as unknown;
        } catch {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Danh sách vùng không đọc được' });
          return z.NEVER;
        }
      })
      .pipe(
        z
          .array(
            z
              .object({
                /** Where the area is, in percent of the frame. */
                x: z.number().min(0).max(100),
                y: z.number().min(0).max(100),
                w: z.number().min(0).max(100),
                h: z.number().min(0).max(100),
                /** The second of the frame shown for it. */
                at: z.number().min(0).max(24 * 3600),
                /** What the reading AI read there, if anything. */
                text: z.string().max(COVER_REVIEW_LIMITS.textMax).optional(),
              })
              .strict(),
          )
          .min(1)
          .max(COVER_REVIEW_LIMITS.areasMax),
      ),
  })
  .strict();
export type CoverReviewArea = z.output<typeof coverReviewQuerySchema>['areas'][number];
export interface CoverReviewResponse {
  /** One verdict for each area, in the order sent. */
  areas: { cover: boolean; reason: string }[];
  model: string;
}
/** What the AI is told when it reviews the areas to cover. */
export const COVER_REVIEW_RULES =
  'Bạn giúp làm lại video quảng cáo. Video gốc có chữ cũ cần che đi để in phụ đề mới. Một máy tìm chữ đã khoanh các vùng có chữ. Bạn nhận một BẢNG KHUNG HÌNH: mỗi ô là một khung hình của video, trong đó một vùng được khoanh bằng khung màu đỏ và ghi “Vùng N” ở góc trên bên trái ô. Với từng vùng, hãy quyết định có cần che hay không. CẦN CHE: chữ được chèn đè lên video sau khi quay, như phụ đề, lời thoại, tiêu đề, chú thích, hashtag, tên kênh, logo hoặc chữ mờ (watermark) của nền tảng hay người đăng, số điện thoại, giá in đè lên hình. KHÔNG CẦN CHE: chữ thuộc về cảnh quay, như chữ in trên sản phẩm, bao bì, nhãn, biển hiệu, áo, màn hình trong cảnh; vùng khoanh nhầm vào thứ không phải chữ (hoa văn, hàng rào, lá cây, vạch kẻ). Nếu không chắc, chọn cần che. Mỗi lý do một câu ngắn tiếng Việt, nói rõ thấy gì trong vùng. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';
/** The request sent with the sheet. */
export function coverReviewPrompt(areas: readonly CoverReviewArea[]): string {
  const where = (a: CoverReviewArea) => {
    const mid = a.y + a.h / 2;
    return mid < 33 ? 'phía trên' : mid < 67 ? 'ở giữa' : 'phía dưới';
  };
  const list = areas
    .map(
      (a, i) =>
        `Vùng ${i + 1}: ${where(a)} khung hình, rộng ${Math.round(a.w)}%, cao ${Math.round(a.h)}%, ở giây ${a.at}${
          a.text ? `; máy đọc chữ đọc được (có thể sai, thiếu dấu): “${a.text.slice(0, COVER_REVIEW_LIMITS.textMax)}”` : ''
        }.`,
    )
    .join('\n');
  return `Bảng có ${areas.length} ô, ${COVER_REVIEW_LIMITS.cols} ô mỗi hàng, ô thứ N là Vùng N.\n${list}\nTrả lời đúng dạng: {"areas": [{"area": 1, "cover": true | false, "reason": "thấy gì trong vùng"}]}, mỗi vùng một phần tử, theo thứ tự.`;
}
/**
 * The AI's verdicts, one for each of `count` areas in order: the first JSON object of its answer.
 * An area it says nothing about is covered. Throws with a reason a person can read when the answer
 * cannot be used.
 */
export function parseCoverReview(answer: string, count: number): CoverReviewResponse['areas'] {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const list = (raw as { areas?: unknown }).areas;
  if (!Array.isArray(list)) throw new Error('AI không trả về danh sách vùng');
  const out = Array.from({ length: count }, () => ({
    cover: true,
    reason: 'AI không nói gì về vùng này, nên vẫn che',
  }));
  list.forEach((v: { area?: unknown; cover?: unknown; reason?: unknown }, i) => {
    const n = typeof v?.area === 'number' && Number.isInteger(v.area) ? v.area - 1 : i;
    if (n < 0 || n >= count || typeof v?.cover !== 'boolean') return;
    const reason =
      typeof v.reason === 'string'
        ? v.reason.replace(/\s+/g, ' ').trim().slice(0, COVER_REVIEW_LIMITS.reasonMax)
        : '';
    out[n] = { cover: v.cover, reason };
  });
  return out;
}
