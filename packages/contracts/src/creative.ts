import { z } from 'zod';
import { VIDEO_GEN_LIMITS, videoGenCostUsd } from './video-ai';

/**
 * The AI Creative Director (Sprint 82, the first part of the agent of the Media AI design): a
 * person says what they need in their own words, and an AI proposes which images and videos of the
 * library to work on, with which of the tools MARIS already has, in which order. MARIS works out
 * what the plan would cost and roughly how long it takes. The plan is a proposal only: nothing is
 * queued, made or paid for until a person opens each tool and runs it.
 */
export const CREATIVE_BRIEF = {
  requestMin: 10,
  requestMax: 1000,
  /** How many files of the library the AI is told about (the newest first). */
  assetsMax: 40,
  stepsMax: 12,
  noteMax: 300,
  summaryMax: 600,
  countMax: 5,
  descriptionMax: 200,
} as const;

export const creativeBriefSchema = z
  .object({
    request: z.string().trim().min(CREATIVE_BRIEF.requestMin).max(CREATIVE_BRIEF.requestMax),
    /** Only files of this folder of the source library, when given. */
    folderId: z.string().uuid().nullable().default(null),
  })
  .strict();
export type CreativeBriefInput = z.input<typeof creativeBriefSchema>;

export type CreativeToolKind = 'image' | 'video';
export interface CreativeTool {
  /** What a person reads. */
  label: string;
  /** What the AI is told the tool does. */
  does: string;
  /** The kind of file the tool works on. */
  on: CreativeToolKind;
  /**
   * USD for one result. 0: done on the company's own Worker. null: paid to an AI by use, the
   * amount is not known ahead. `perSecond`: paid by the second of video made.
   */
  usd: number | null | 'perSecond';
  /** A rough number of minutes for one result (not measured on the company's machines). */
  minutes: number;
  /** The frame of the source library page where a person runs it. */
  where: string;
}

/**
 * What one image made by the cloud AI has cost in the owner's real runs (about 0.05 USD at high
 * quality, 2026-12-01); the real amount depends on the size and quality chosen.
 */
const CLOUD_IMAGE_USD = 0.05;

/** The tools the Creative Director may plan with: each exists in MARIS and is run by a person. */
export const CREATIVE_TOOLS = {
  'img.remove_bg': {
    label: 'Tách nền ảnh',
    does: 'tách sản phẩm khỏi nền, cho ảnh nền trong suốt',
    on: 'image',
    usd: 0,
    minutes: 2,
    where: 'Sửa ảnh bằng AI',
  },
  'img.marketplace': {
    label: 'Ảnh sàn thương mại chuẩn',
    does: 'tách nền, đặt nền trắng, phóng to nếu ảnh nhỏ và cắt vuông 1:1 cho sàn thương mại',
    on: 'image',
    usd: 0,
    minutes: 3,
    where: 'Sửa ảnh bằng AI',
  },
  'img.layout': {
    label: 'Bố cục ảnh quảng cáo',
    does: 'đặt tiêu đề, giá, nút kêu gọi và logo lên ảnh theo mẫu, làm được nhiều cỡ nền tảng một lần; chữ do người nhập',
    on: 'image',
    usd: 0,
    minutes: 2,
    where: 'Sửa ảnh bằng AI',
  },
  'img.resize_platform': {
    label: 'Ảnh theo cỡ từng nền tảng',
    does: 'đổi một ảnh sang cỡ của Facebook, Instagram, TikTok, YouTube (không thêm chữ)',
    on: 'image',
    usd: 0,
    minutes: 1,
    where: 'Xử lý ảnh',
  },
  'img.replace_bg': {
    label: 'AI vẽ nền mới quanh sản phẩm',
    does: 'giữ nguyên sản phẩm, vẽ một cảnh nền mới theo lời tả',
    on: 'image',
    usd: CLOUD_IMAGE_USD,
    minutes: 1,
    where: 'AI sửa ảnh (trả tiền theo lần)',
  },
  'img.relight': {
    label: 'AI chỉnh ánh sáng',
    does: 'chỉnh ánh sáng của ảnh sản phẩm cho sáng và đều hơn',
    on: 'image',
    usd: CLOUD_IMAGE_USD,
    minutes: 1,
    where: 'AI sửa ảnh (trả tiền theo lần)',
  },
  'img.erase_object': {
    label: 'AI xóa vật thừa',
    does: 'xóa vật thừa trong vùng người dùng khoanh',
    on: 'image',
    usd: CLOUD_IMAGE_USD,
    minutes: 1,
    where: 'AI sửa ảnh (trả tiền theo lần)',
  },
  'img.translate_text': {
    label: 'AI dịch chữ trong ảnh',
    does: 'dịch chữ có sẵn trong ảnh sang ngôn ngữ khác, mỗi ngôn ngữ một ảnh',
    on: 'image',
    usd: CLOUD_IMAGE_USD,
    minutes: 1,
    where: 'AI sửa ảnh (trả tiền theo lần)',
  },
  'vid.image_to_video': {
    label: 'AI làm video từ ảnh (Kling)',
    does: 'làm một video ngắn 3 đến 15 giây bắt đầu từ một ảnh, theo lời tả chuyển động',
    on: 'image',
    usd: 'perSecond',
    minutes: 4,
    where: 'AI làm video từ ảnh này (Kling)',
  },
  'vid.subtitle': {
    label: 'Phụ đề tự động',
    does: 'nghe lời trong video và làm phụ đề',
    on: 'video',
    usd: 0,
    minutes: 5,
    where: 'Phụ đề',
  },
  'vid.localize': {
    label: 'Bản địa hóa video',
    does: 'dịch phụ đề và lồng tiếng sang ngôn ngữ khác',
    on: 'video',
    usd: null,
    minutes: 8,
    where: 'Xử lý video',
  },
  'vid.cover_text': {
    label: 'Che chữ cũ, đặt chữ mới trên video',
    does: 'tìm chữ cũ in sẵn trên video (ví dụ chữ tiếng nước ngoài), che đi và đè phụ đề hoặc chữ mới lên đúng chỗ đó',
    on: 'video',
    usd: 0,
    minutes: 8,
    where: 'Xử lý video',
  },
  'vid.assemble': {
    label: 'Dựng video từ các cảnh',
    does: 'chia cảnh, chọn cảnh hay, nối lại và thêm chữ, nhạc, giọng đọc',
    on: 'video',
    usd: 0,
    minutes: 10,
    where: 'Dựng video từ nhiều đoạn',
  },
  'vid.variants': {
    label: 'Nhiều biến thể để thử quảng cáo',
    does: 'làm nhiều bản của một video dựng, khác cảnh mở đầu, chữ kêu gọi hoặc giọng đọc',
    on: 'video',
    usd: 0,
    minutes: 15,
    where: 'Dựng video từ nhiều đoạn',
  },
  'vid.reframe': {
    label: 'Đổi khung video theo nền tảng',
    does: 'đổi video ngang thành dọc hoặc vuông, khung hình bám theo chủ thể',
    on: 'video',
    usd: 0,
    minutes: 5,
    where: 'Xử lý video',
  },
  'vid.stabilize_color': {
    label: 'Chống rung và chỉnh màu',
    does: 'chống rung và chỉnh màu cho video quay tay',
    on: 'video',
    usd: 0,
    minutes: 8,
    where: 'Xử lý video',
  },
} as const satisfies Record<string, CreativeTool>;
export type CreativeToolKey = keyof typeof CREATIVE_TOOLS;
export const CREATIVE_TOOL_KEYS = Object.keys(CREATIVE_TOOLS) as CreativeToolKey[];

/** What the AI is told when it plans. */
export const CREATIVE_BRIEF_RULES =
  'Bạn là đạo diễn sáng tạo của một doanh nghiệp bán hàng. Từ yêu cầu của người dùng, danh sách ảnh và video có trong kho và danh sách công cụ, hãy lập một kế hoạch làm việc: mỗi bước dùng đúng một công cụ trên đúng một tệp. Chỉ dùng số của những tệp có trong danh sách và mã của những công cụ có trong danh sách; công cụ cho ảnh chỉ dùng trên ảnh, công cụ cho video chỉ dùng trên video. Ưu tiên kế hoạch ngắn và rẻ: không thêm bước không cần cho yêu cầu. Lời dặn của mỗi bước viết tiếng Việt, cụ thể, chỉ dựa trên tên và mô tả của tệp: không bịa giá, khuyến mãi, tên thương hiệu hay công dụng. Tên tệp có thể bằng tiếng nước ngoài hoặc không nói rõ nội dung: khi yêu cầu không nêu tên một sản phẩm cụ thể, hãy chọn những tệp đúng loại và có vẻ hợp nhất, rồi nói rõ trong summary rằng bạn chọn theo phỏng đoán từ tên tệp và người dùng cần xem lại. Khi người dùng cần nhiều kết quả, có thể dùng nhiều tệp khác nhau, mỗi tệp một nhóm bước. Chỉ trả về danh sách bước rỗng khi kho không có tệp nào đúng loại mà yêu cầu cần, hoặc không công cụ nào làm được việc đó; khi ấy nói rõ còn thiếu gì. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';

export interface CreativeAsset {
  id: string;
  title: string;
  kind: CreativeToolKind;
  description: string;
}

/** The request: what the person wants, the files and the tools. */
export function creativeBriefPrompt(request: string, assets: readonly CreativeAsset[]): string {
  const files = assets
    .map(
      (a, i) =>
        `Tệp ${i + 1} (${a.kind === 'image' ? 'ảnh' : 'video'}): ${a.title}${a.description ? `. ${a.description}` : ''}`,
    )
    .join('\n');
  const tools = CREATIVE_TOOL_KEYS.map((k) => {
    const t = CREATIVE_TOOLS[k];
    const cost =
      t.usd === 'perSecond' ? 'tốn tiền theo giây' : t.usd === 0 ? 'không tốn tiền' : 'tốn tiền';
    return `${k} (cho ${t.on === 'image' ? 'ảnh' : 'video'}, ${cost}): ${t.does}`;
  }).join('\n');
  return `Yêu cầu của người dùng: ${request}\n\nKho có ${assets.length} tệp:\n${files}\n\nCông cụ:\n${tools}\n\nTrả lời đúng dạng: {"summary": "hai ba câu về kế hoạch, hoặc về thứ còn thiếu", "steps": [{"tool": "mã công cụ", "file": số tệp, "note": "lời dặn cho bước này", "count": số kết quả cần làm (1 đến ${CREATIVE_BRIEF.countMax}), "seconds": số giây video (chỉ với vid.image_to_video, ${VIDEO_GEN_LIMITS.minSec} đến ${VIDEO_GEN_LIMITS.maxSec})}]}. Nhiều nhất ${CREATIVE_BRIEF.stepsMax} bước.`;
}

export interface CreativeStep {
  tool: CreativeToolKey;
  /** The place of the file in the list given to the AI (from 0). */
  file: number;
  note: string;
  count: number;
  /** Only for vid.image_to_video. */
  seconds: number | null;
}
export interface CreativePlan {
  summary: string;
  steps: CreativeStep[];
  /** Steps of the answer that were left out: an unknown tool or file, or the wrong kind of file. */
  dropped: number;
}

/**
 * The AI's answer as a plan: the first JSON object in it. MARIS does not trust the answer: a step
 * with a tool or a file that is not in the lists, or a tool on the wrong kind of file, is left out
 * and counted; numbers are brought into their limits. Throws with a reason a person can read when
 * the answer cannot be used at all.
 */
export function parseCreativePlan(answer: string, assets: readonly CreativeAsset[]): CreativePlan {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.steps)) throw new Error('AI không trả về danh sách bước');
  const tidy = (t: unknown, max: number) =>
    typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const whole = (n: unknown, min: number, max: number, or: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : or;
  const steps: CreativeStep[] = [];
  let dropped = 0;
  for (const s of o.steps as Record<string, unknown>[]) {
    const tool = typeof s?.tool === 'string' ? (s.tool as CreativeToolKey) : null;
    const file = Number.isInteger(s?.file) ? (s.file as number) - 1 : -1;
    const asset = assets[file];
    if (
      !tool ||
      !Object.hasOwn(CREATIVE_TOOLS, tool) ||
      !asset ||
      CREATIVE_TOOLS[tool].on !== asset.kind ||
      steps.length >= CREATIVE_BRIEF.stepsMax
    ) {
      dropped++;
      continue;
    }
    steps.push({
      tool,
      file,
      note: tidy(s.note, CREATIVE_BRIEF.noteMax),
      count: whole(s.count, 1, CREATIVE_BRIEF.countMax, 1),
      seconds:
        tool === 'vid.image_to_video'
          ? whole(
              s.seconds,
              VIDEO_GEN_LIMITS.minSec,
              VIDEO_GEN_LIMITS.maxSec,
              VIDEO_GEN_LIMITS.defaultSec,
            )
          : null,
    });
  }
  const summary = tidy(o.summary, CREATIVE_BRIEF.summaryMax);
  if (!steps.length && dropped) throw new Error('AI không đề xuất được bước nào dùng được');
  if (!steps.length && !summary) throw new Error('AI không đề xuất bước nào và không nói vì sao');
  return { summary, steps, dropped };
}

/**
 * What a step would cost in USD, or null when it is paid by use and not known ahead. A video from
 * an image is priced as the cheaper Kling model at 720p.
 */
export function creativeStepCostUsd(step: CreativeStep): number | null {
  const usd = CREATIVE_TOOLS[step.tool].usd;
  if (usd === null) return null;
  const one =
    usd === 'perSecond'
      ? videoGenCostUsd('kling-4.0-flash', '720p', step.seconds ?? VIDEO_GEN_LIMITS.defaultSec)
      : usd;
  return one === null ? null : Math.round(one * step.count * 1000) / 1000;
}

/** How many kept plans are listed (the newest first). */
export const CREATIVE_PLANS_MAX = 20;

/** Ticks, or unticks, one step of a kept plan as done. */
export const creativePlanStepSchema = z
  .object({
    /** The step, counted from 0. */
    step: z
      .number()
      .int()
      .min(0)
      .max(CREATIVE_BRIEF.stepsMax - 1),
    done: z.boolean(),
  })
  .strict();
export type CreativePlanStepInput = z.infer<typeof creativePlanStepSchema>;

/**
 * A proposed plan with what MARIS worked out about it. Nothing is queued or made; the plan itself
 * is kept (Sprint 84) so a person can come back to it and tick the steps they have done.
 */
export interface CreativeBriefResponse {
  /** null: a plan without steps, which is answered but not kept. */
  id: string | null;
  /** What the person asked for. */
  request: string;
  createdAt: string;
  summary: string;
  steps: {
    tool: CreativeToolKey;
    label: string;
    /** The frame of the source library page where a person runs this step. */
    where: string;
    assetId: string;
    assetTitle: string;
    assetKind: CreativeToolKind;
    note: string;
    count: number;
    seconds: number | null;
    /** null: paid by use, not known ahead. */
    costUsd: number | null;
    minutes: number;
    /** Ticked by a person once they have run the step. */
    done: boolean;
  }[];
  /** The sum of the steps whose cost is known. */
  totalUsd: number;
  /** How many steps are paid by use and are not in the sum. */
  unpriced: number;
  totalMinutes: number;
  dropped: number;
  /** How many files of the library the AI was told about. */
  assets: number;
  model: string;
}
