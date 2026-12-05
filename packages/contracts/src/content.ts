import { z } from 'zod';
import { localizeBaseSchema, SUBTITLE_LANGUAGES, type SubtitleLanguage } from './subtitles';
import type { VisualCheckResponse } from './media-ai';
import {
  ASSEMBLE_LIMITS,
  endAfterStart,
  mediaAssembleObject,
  mediaVideoObject,
  SUBTITLE_NEEDS_COVER,
  subtitleHasItsCover,
  workerJobInputSchemas,
  type AssembleStill,
  type TextLevel,
  type TextSpan,
  type AssembleTransition,
  type ImagePreset,
  type VideoCover,
  type WorkerJobStatus,
} from './worker-jobs';

/**
 * Content libraries (spec Part 11): the source library (M09) keeps original files, product facts and
 * references with where they came from and the right to use them; the output library (M10) keeps
 * finished content as numbered versions that are never overwritten, each traceable to its sources,
 * the Skill or Workflow that made it and its approval.
 */

export const ASSET_KINDS = [
  'video',
  'image',
  'audio',
  'document',
  'text',
  'product',
  'reference',
] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const ASSET_KIND_LABEL: Record<AssetKind, string> = {
  video: 'Video gốc',
  image: 'Hình ảnh gốc',
  audio: 'Âm thanh gốc',
  document: 'Tài liệu',
  text: 'Văn bản',
  product: 'Thông tin sản phẩm',
  reference: 'Nội dung tham khảo',
};
/** Kinds that hold a file; the others hold text or product facts. */
export const FILE_ASSET_KINDS = ['video', 'image', 'audio', 'document'] as const;

export const ASSET_SOURCES = ['upload', 'manual', 'connector', 'url'] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];
export const ASSET_SOURCE_LABEL: Record<AssetSource, string> = {
  upload: 'Tải lên thủ công',
  manual: 'Nhập tay',
  connector: 'Từ Connector',
  url: 'Từ đường dẫn',
};

export const RIGHTS_STATUSES = [
  'owned',
  'licensed',
  'permission',
  'unknown',
  'restricted',
] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];
export const RIGHTS_LABEL: Record<RightsStatus, string> = {
  owned: 'Của doanh nghiệp',
  licensed: 'Có giấy phép',
  permission: 'Được chủ sở hữu cho phép',
  unknown: 'Chưa rõ quyền',
  restricted: 'Không được dùng',
};
/** Rights that allow a finished item made from the asset to be approved. */
export const USABLE_RIGHTS: readonly RightsStatus[] = ['owned', 'licensed', 'permission'];

export const CONTENT_LIBRARIES = ['source', 'output'] as const;
export type ContentLibrary = (typeof CONTENT_LIBRARIES)[number];

export const ITEM_KINDS = ['video', 'image', 'text', 'ad', 'audio', 'other'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABEL: Record<ItemKind, string> = {
  video: 'Video',
  image: 'Hình ảnh',
  text: 'Bài viết',
  ad: 'Nội dung quảng cáo',
  audio: 'Âm thanh',
  other: 'Khác',
};

export const PLATFORMS = [
  'facebook',
  'instagram',
  'tiktok',
  'youtube',
  'google',
  'website',
  'shopify',
  'email',
  'other',
] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABEL: Record<Platform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  google: 'Google',
  website: 'Website',
  shopify: 'Shopify',
  email: 'Email',
  other: 'Khác',
};

export const ITEM_STATUSES = [
  'draft',
  'in_review',
  'approved',
  'rejected',
  'published',
  'archived',
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  draft: 'Bản nháp',
  in_review: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Bị từ chối',
  published: 'Đã xuất bản',
  archived: 'Lưu trữ',
};

export const LANGUAGES: Record<string, string> = { vi: 'Tiếng Việt', en: 'Tiếng Anh' };

export const CONTENT_LIMITS = {
  bodyMaxChars: 200_000,
  tagsMax: 30,
  sourcesMax: 50,
} as const;

const tag = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(50)
  .regex(/^[\p{L}\p{N} _.-]+$/u, 'Tag chỉ gồm chữ, số, khoảng trắng và _ . -');
const tags = z
  .array(tag)
  .max(CONTENT_LIMITS.tagsMax)
  .transform((t) => [...new Set(t)]);
const isoDate = z.iso.datetime({ offset: true });

export const productFactsSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    sku: z.string().trim().max(100).optional(),
    price: z.number().min(0).max(1e12).optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    url: z.url().max(1000).optional(),
    /** Facts the AI may use, e.g. Chất liệu: cotton 100%. */
    specs: z
      .array(
        z.object({
          key: z.string().trim().min(1).max(100),
          value: z.string().trim().min(1).max(1000),
        }),
      )
      .max(100)
      .default([]),
  })
  .strict();
export type ProductFacts = z.infer<typeof productFactsSchema>;

const rightsFields = {
  rightsStatus: z.enum(RIGHTS_STATUSES).default('unknown'),
  rightsHolder: z.string().trim().max(200).nullable().default(null),
  rightsNote: z.string().trim().max(2000).nullable().default(null),
  rightsExpiresAt: isoDate.nullable().default(null),
};

/** A source asset without a file: text, product facts or a reference. */
export const createAssetSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: z.enum(['text', 'product', 'reference']),
    description: z.string().trim().max(5000).nullable().default(null),
    body: z.string().max(CONTENT_LIMITS.bodyMaxChars).nullable().default(null),
    product: productFactsSchema.nullable().default(null),
    folderId: z.uuid().nullable().default(null),
    source: z.enum(['manual', 'connector', 'url']).default('manual'),
    sourceRef: z.string().trim().max(1000).nullable().default(null),
    tags: tags.default([]),
    ...rightsFields,
  })
  .refine((a) => (a.kind === 'product' ? !!a.product : !!a.body?.trim()), {
    message: 'Sản phẩm cần thông tin sản phẩm; văn bản và tham khảo cần nội dung',
    path: ['body'],
  });
export type CreateAsset = z.input<typeof createAssetSchema>;

/** Metadata of an uploaded file, sent as query parameters with the upload. */
export const uploadAssetQuery = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  folderId: z.uuid().optional(),
  rightsStatus: z.enum(RIGHTS_STATUSES).default('unknown'),
  rightsHolder: z.string().trim().max(200).optional(),
  tags: z
    .string()
    .max(2000)
    .optional()
    .transform((s) =>
      s
        ? s
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [],
    )
    .pipe(tags),
  sourceRef: z.string().trim().max(1000).optional(),
});

/** Editing an asset changes its description, never its file or (once used) its facts. */
export const updateAssetSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable(),
    folderId: z.uuid().nullable(),
    tags,
    sourceRef: z.string().trim().max(1000).nullable(),
    rightsStatus: z.enum(RIGHTS_STATUSES),
    rightsHolder: z.string().trim().max(200).nullable(),
    rightsNote: z.string().trim().max(2000).nullable(),
    rightsExpiresAt: isoDate.nullable(),
  })
  .partial();
export type UpdateAsset = z.input<typeof updateAssetSchema>;

export const assetsQuery = z.object({
  q: z.string().trim().max(200).optional(),
  kind: z.enum(ASSET_KINDS).optional(),
  folderId: z.uuid().optional(),
  tag: z.string().trim().toLowerCase().max(50).optional(),
  rights: z.enum(RIGHTS_STATUSES).optional(),
  archived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const createFolderSchema = z.object({
  library: z.enum(CONTENT_LIBRARIES),
  name: z.string().trim().min(1).max(100),
  parentId: z.uuid().nullable().default(null),
});
export type CreateFolder = z.input<typeof createFolderSchema>;
export const renameFolderSchema = z.object({ name: z.string().trim().min(1).max(100) });

/** Where a version came from. */
const lineage = {
  sourceAssetIds: z
    .array(z.uuid())
    .max(CONTENT_LIMITS.sourcesMax)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  skillId: z.uuid().nullable().default(null),
  workflowRunId: z.uuid().nullable().default(null),
  aiTaskId: z.uuid().nullable().default(null),
  note: z.string().trim().max(1000).nullable().default(null),
};

export const createItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(ITEM_KINDS),
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Mã ngôn ngữ dạng vi, en hoặc en-US')
    .default('vi'),
  market: z.string().trim().max(50).nullable().default(null),
  platform: z.enum(PLATFORMS).nullable().default(null),
  folderId: z.uuid().nullable().default(null),
  tags: tags.default([]),
  /** The first version's text; a file version can be added after. */
  body: z.string().max(CONTENT_LIMITS.bodyMaxChars).nullable().default(null),
  ...lineage,
});
export type CreateItem = z.input<typeof createItemSchema>;

export const updateItemSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    market: z.string().trim().max(50).nullable(),
    platform: z.enum(PLATFORMS).nullable(),
    folderId: z.uuid().nullable(),
    tags,
  })
  .partial();
export type UpdateItem = z.input<typeof updateItemSchema>;

/** A new text version. File versions are uploaded with the same lineage fields as query parameters. */
export const createVersionSchema = z.object({
  body: z.string().min(1).max(CONTENT_LIMITS.bodyMaxChars),
  ...lineage,
});
export type CreateVersion = z.input<typeof createVersionSchema>;

export const uploadVersionQuery = z.object({
  sourceAssetIds: z
    .string()
    .max(2000)
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : [])),
  note: z.string().trim().max(1000).optional(),
});

export const reviewSchema = z.object({
  note: z.string().trim().max(1000).nullable().default(null),
});
export type Review = z.input<typeof reviewSchema>;
export const publishSchema = z.object({
  url: z.url().max(1000).nullable().default(null),
});
export type Publish = z.input<typeof publishSchema>;

export const itemsQuery = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  platform: z.enum(PLATFORMS).optional(),
  language: z.string().max(10).optional(),
  folderId: z.uuid().optional(),
  tag: z.string().trim().toLowerCase().max(50).optional(),
  sourceAssetId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export interface FolderResponse {
  id: string;
  library: ContentLibrary;
  name: string;
  parentId: string | null;
  count: number;
}

export interface FileInfo {
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
}

export interface AssetResponse {
  id: string;
  title: string;
  kind: AssetKind;
  description: string | null;
  body: string | null;
  product: ProductFacts | null;
  file: FileInfo | null;
  folderId: string | null;
  source: AssetSource;
  sourceRef: string | null;
  rightsStatus: RightsStatus;
  rightsHolder: string | null;
  rightsNote: string | null;
  rightsExpiresAt: string | null;
  /** Rights allow use now (a usable status that has not expired). */
  usable: boolean;
  verifiedAt: string | null;
  verifiedByName: string | null;
  tags: string[];
  /** Finished items whose versions use this asset. */
  usedBy: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface VersionResponse {
  id: string;
  version: number;
  body: string | null;
  file: FileInfo | null;
  sources: {
    id: string;
    title: string;
    kind: AssetKind;
    rightsStatus: RightsStatus;
    usable: boolean;
  }[];
  skillId: string | null;
  skillName: string | null;
  workflowRunId: string | null;
  aiTaskId: string | null;
  /** Numbers or claims in an AI-written version that its facts do not support. */
  aiWarnings: string[];
  /** The Media Worker job that made this version's file. */
  workerJobId: string | null;
  /** Size and length read from the file (images and videos), when they could be read. */
  media: { width: number | null; height: number | null; durationSec: number | null } | null;
  note: string | null;
  createdByName: string;
  createdAt: string;
}

export interface ItemResponse {
  id: string;
  title: string;
  kind: ItemKind;
  language: string;
  market: string | null;
  platform: Platform | null;
  status: ItemStatus;
  folderId: string | null;
  tags: string[];
  currentVersion: number;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  publishedUrl: string | null;
  publishedAt: string | null;
  /** The item this one was made from in another language, market or platform. */
  variantOf: string | null;
  /** Result of the automatic quality checks on the current version (null: no version yet). */
  qaStatus: QaStatus | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemDetailResponse extends ItemResponse {
  versions: VersionResponse[];
  /** Why the item cannot be approved now, e.g. a source without usable rights. */
  approvalBlockers: string[];
  /** The automatic quality checks of the current version. */
  qa: QaReport | null;
  /** What an AI found comparing the current version with its source image; null when not asked. */
  visualCheck: VisualCheckResponse | null;
  /** AI writing runs for this item, newest first. */
  generations: GenerationResponse[];
  /** Items made from this one in other languages, markets or platforms. */
  variants: {
    id: string;
    title: string;
    language: string;
    platform: Platform | null;
    status: ItemStatus;
  }[];
}

// ------------------------------------------------------------------------- AI content writing

/**
 * AI content writing (spec Part 13, M13). The AI writes the next version of an item from verified
 * product facts and reference sources, as an AI task already approved by the person who asked.
 * Product facts must be verified first. The result is checked: numbers and advertising claims the
 * facts do not support become warnings, and an AI version with warnings cannot be approved until a
 * person edits it into a new version.
 */
export const CONTENT_AI_LIMITS = {
  briefMaxChars: 4000,
  productsMax: 10,
  referencesMax: 20,
  /** Reference text sent to the AI, in total. */
  referenceChars: 20_000,
  budgetDefaultUsd: 0.2,
  budgetMaxUsd: 2,
  timeoutSec: 300,
} as const;

/** Suggested tones; any short text is accepted. */
export const CONTENT_TONES = [
  'Thân thiện, gần gũi',
  'Chuyên nghiệp, đáng tin',
  'Hào hứng, năng động',
  'Sang trọng, tinh tế',
  'Ngắn gọn, đi thẳng vào ý',
] as const;

const language = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Mã ngôn ngữ dạng vi, en hoặc en-US');
const aiRun = {
  brief: z.string().trim().max(CONTENT_AI_LIMITS.briefMaxChars).nullable().default(null),
  tone: z.string().trim().max(100).nullable().default(null),
  budgetUsd: z
    .number()
    .positive()
    .max(CONTENT_AI_LIMITS.budgetMaxUsd)
    .default(CONTENT_AI_LIMITS.budgetDefaultUsd),
  agentId: z.uuid().nullable().default(null),
};

/** Ask the AI to write the next version of an item. */
export const generateSchema = z.object({
  /** Verified product facts the text may use. */
  productAssetIds: z
    .array(z.uuid())
    .max(CONTENT_AI_LIMITS.productsMax)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  /** Text and reference sources to draw on. */
  sourceAssetIds: z
    .array(z.uuid())
    .max(CONTENT_AI_LIMITS.referencesMax)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  ...aiRun,
});
export type Generate = z.input<typeof generateSchema>;

/**
 * A caption written by AI for posting a video or image item (Sprint 100): from the item's title
 * and note, the titles of its sources, the Vietnamese subtitles of its source videos and verified
 * product facts. It is only a draft put in the caption box; nothing is kept. Since Sprint 101 it
 * is written for the place it is posted to: Facebook and Instagram, TikTok, or YouTube (a title,
 * a description and tags).
 */
export const CAPTION_LIMITS = {
  /** Instagram's and TikTok's limit. */
  maxChars: 2200,
  hashtagsMax: 30,
  hintMax: 500,
  /** Subtitle text sent to the AI, in total. */
  subtitleChars: 3000,
  timeoutSec: 120,
  /** YouTube (Sprint 101): its upload rules, as in `YOUTUBE_RULES`. */
  youtubeTitleChars: 100,
  youtubeDescriptionBytes: 5000,
  youtubeTagsChars: 500,
  youtubeTagChars: 100,
  youtubeTagsMax: 50,
} as const;
export const CAPTION_PLATFORMS = ['meta', 'tiktok', 'youtube'] as const;
export type CaptionPlatform = (typeof CAPTION_PLATFORMS)[number];
export const captionDraftSchema = z
  .object({
    /** Verified product facts the caption may use, besides those the item was made from. */
    productAssetIds: z
      .array(z.uuid())
      .max(CONTENT_AI_LIMITS.productsMax)
      .default([])
      .transform((ids) => [...new Set(ids)]),
    /** What the person wants said, in a few words: an offer, a tone, a call to action. */
    hint: z.string().trim().max(CAPTION_LIMITS.hintMax).default(''),
    /** Where it is posted (Sprint 101); Facebook and Instagram when left out. */
    platform: z.enum(CAPTION_PLATFORMS).default('meta'),
  })
  .strict();
export type CaptionDraft = z.input<typeof captionDraftSchema>;
export interface CaptionDraftResponse {
  /** The caption; for YouTube, the description. */
  caption: string;
  /** YouTube only: the video's title and tags. */
  title?: string;
  tags?: string[];
  /** Numbers or claims that are not in the facts given, for the person to check. */
  warnings: string[];
  model: string;
  costUsd: number | null;
}
const CAPTION_FACT_RULES = [
  'Tên tệp và phụ đề có thể bằng tiếng nước ngoài (ví dụ tiếng Trung): chỉ lấy ý, không chép nguyên văn, không giữ chữ nước ngoài.',
  'Chỉ dùng thông số, giá, chất liệu, kích thước có trong DỮ LIỆU SẢN PHẨM ĐÃ XÁC MINH hoặc GỢI Ý. Không tự thêm con số, chứng nhận, giải thưởng. Không dùng “tốt nhất”, “số 1”, “rẻ nhất”, “cam kết”, “chính hãng” nếu dữ liệu không nói vậy.',
];
/** What the AI is told when it writes a caption for each place. */
export function captionRules(platform: CaptionPlatform): string {
  if (platform === 'youtube')
    return [
      'Bạn là người viết nội dung bán hàng trên YouTube cho một cửa hàng ở Việt Nam.',
      'Viết tiếng Việt có dấu cho video được mô tả: một tiêu đề hấp dẫn, rõ sản phẩm, dễ tìm kiếm; một phần mô tả gồm 2 đến 4 đoạn ngắn (video có gì, lợi ích của sản phẩm, lời kêu gọi đăng ký kênh, bình luận hay nhắn tin đặt hàng) và cuối mô tả một dòng 3 đến 5 hashtag; rồi 5 đến 15 thẻ là từ khóa người xem hay tìm.',
      ...CAPTION_FACT_RULES,
      `Tiêu đề tối đa ${CAPTION_LIMITS.youtubeTitleChars} ký tự, không có hashtag. Mô tả tối đa 4000 ký tự. Mỗi thẻ tối đa 30 ký tự, không có dấu #.`,
      'Trả lời đúng theo mẫu sau, không giải thích, không bọc trong khối mã:',
      'TIÊU ĐỀ: <tiêu đề>',
      'MÔ TẢ:',
      '<mô tả, có thể nhiều dòng>',
      'THẺ: <thẻ 1>, <thẻ 2>, <thẻ 3>',
    ].join('\n');
  return [
    platform === 'tiktok'
      ? 'Bạn là người viết nội dung bán hàng trên TikTok cho một cửa hàng ở Việt Nam.'
      : 'Bạn là người viết nội dung bán hàng trên Facebook và Instagram cho một cửa hàng ở Việt Nam.',
    platform === 'tiktok'
      ? 'Viết MỘT chú thích tiếng Việt có dấu, ngắn gọn, bắt trend, cho video được mô tả: một câu mở đầu gây tò mò, 1 đến 2 câu ngắn nói điều người xem thấy trong video, một lời kêu gọi (bình luận, bấm giỏ hàng, nhắn tin), rồi một dòng 3 đến 6 hashtag liên quan, tiếng Việt không dấu hoặc tiếng Anh. Cả chú thích nên dưới 300 ký tự.'
      : 'Viết MỘT chú thích tiếng Việt có dấu, tự nhiên, dễ đọc trên điện thoại, cho video hoặc ảnh được mô tả: một câu mở đầu gây chú ý, 2 đến 4 câu ngắn nói điều người xem thấy trong video và lợi ích của sản phẩm, một lời kêu gọi (nhắn tin, bình luận, đặt hàng), rồi một dòng 5 đến 10 hashtag liên quan, tiếng Việt không dấu hoặc tiếng Anh.',
    ...CAPTION_FACT_RULES,
    `Tối đa ${CAPTION_LIMITS.maxChars} ký tự và ${CAPTION_LIMITS.hashtagsMax} hashtag. Có thể dùng vài biểu tượng cảm xúc, không lạm dụng.`,
    'Chỉ trả về chú thích để đăng, không giải thích, không tiêu đề, không bọc trong khối mã.',
  ].join('\n');
}
/** The Facebook and Instagram rules (Sprint 100). */
export const CAPTION_RULES = captionRules('meta');
/** The request: everything known about the item. */
export function captionPrompt(o: {
  title: string;
  note: string;
  sources: readonly string[];
  subtitles: string;
  facts: string;
  hint: string;
}): string {
  return [
    `TÊN THÀNH PHẨM: ${o.title}`,
    o.note ? `GHI CHÚ CỦA NGƯỜI LÀM: ${o.note.slice(0, 600)}` : '',
    o.sources.length
      ? `NGUỒN (tên tệp gốc): ${o.sources.map((t) => t.slice(0, 200)).join(' | ')}`
      : '',
    o.subtitles ? `PHỤ ĐỀ TIẾNG VIỆT CỦA VIDEO:\n${o.subtitles}` : '',
    `DỮ LIỆU SẢN PHẨM ĐÃ XÁC MINH:\n${o.facts}`,
    o.hint ? `GỢI Ý CỦA NGƯỜI ĐĂNG: ${o.hint}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
const unwrap = (answer: string) => {
  const t = answer
    .trim()
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```$/, '')
    .trim();
  return /^["“].*["”]$/s.test(t) ? t.slice(1, -1).trim() : t;
};
const tidyLines = (t: string) =>
  t
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
/**
 * The AI's caption made ready for the box: no code fence or quotes around it, at most
 * `hashtagsMax` hashtags (the later ones dropped) and `maxChars` characters.
 */
export function tidyCaption(answer: string): string {
  let tags = 0;
  const t = tidyLines(
    unwrap(answer).replace(/(^|\s)#[\p{L}\p{N}_]+/gu, (m) =>
      ++tags > CAPTION_LIMITS.hashtagsMax ? '' : m,
    ),
  );
  return t.length > CAPTION_LIMITS.maxChars ? t.slice(0, CAPTION_LIMITS.maxChars).trimEnd() : t;
}
/** Cut text to a number of UTF-8 bytes without splitting a character. */
function cutBytes(t: string, max: number): string {
  const enc = new TextEncoder();
  if (enc.encode(t).length <= max) return t;
  let out = '';
  let used = 0;
  for (const ch of t) {
    const n = enc.encode(ch).length;
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out.trimEnd();
}
/**
 * The AI's YouTube answer (Sprint 101), "TIÊU ĐỀ: …", "MÔ TẢ:" and "THẺ: …", made to fit
 * YouTube's rules: a title without hashtags of at most 100 characters, a description of at most
 * 5000 bytes, and tags without "#" of at most 500 characters in all. An answer without the
 * headings is taken as the description.
 */
export function parseYoutubeDraft(answer: string): {
  title: string;
  description: string;
  tags: string[];
} {
  const t = unwrap(answer);
  const head = (name: string) => new RegExp(`^\\s*\\**\\s*${name}\\s*\\**\\s*:\\s*\\**`, 'imu');
  const at = (name: string) => {
    const m = head(name).exec(t);
    return m ? { start: m.index, end: m.index + m[0].length } : null;
  };
  const marks = [
    ['title', at('TIÊU ĐỀ')],
    ['description', at('MÔ TẢ')],
    ['tags', at('THẺ')],
  ] as const;
  const found = marks.filter((m) => m[1] !== null) as [string, { start: number; end: number }][];
  const part = (key: string) => {
    const i = found.findIndex((m) => m[0] === key);
    if (i < 0) return null;
    const next = found
      .map((m) => m[1].start)
      .filter((s) => s > found[i]![1].start)
      .sort((a, b) => a - b)[0];
    return t.slice(found[i]![1].end, next ?? t.length).trim();
  };
  const rawTitle = part('title') ?? '';
  const rawDescription = found.length ? (part('description') ?? '') : t;
  const title = [
    ...rawTitle
      .split('\n')[0]!
      .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, CAPTION_LIMITS.youtubeTitleChars)
    .join('')
    .trim();
  const description = cutBytes(tidyLines(rawDescription), CAPTION_LIMITS.youtubeDescriptionBytes);
  const tags: string[] = [];
  let chars = 0;
  for (const raw of (part('tags') ?? '').split(/[,\n]/)) {
    const tag = raw
      .replace(/^[\s#*-]+/, '')
      .replace(/[\s*]+$/, '')
      .replace(/\s+/g, ' ');
    if (!tag || tag.length > CAPTION_LIMITS.youtubeTagChars) continue;
    if (tags.some((x) => x.toLowerCase() === tag.toLowerCase())) continue;
    if (tags.length >= CAPTION_LIMITS.youtubeTagsMax) break;
    if (chars + tag.length > CAPTION_LIMITS.youtubeTagsChars) break;
    tags.push(tag);
    chars += tag.length;
  }
  return { title, description, tags };
}

/** Make a new item from this one's current text, in another language, market or platform. */
export const variantSchema = z.object({
  language,
  market: z.string().trim().max(50).nullable().default(null),
  platform: z.enum(PLATFORMS).nullable().default(null),
  title: z.string().trim().min(1).max(200).nullable().default(null),
  ...aiRun,
});
export type Variant = z.input<typeof variantSchema>;

export const GENERATION_STATUSES = ['running', 'done', 'failed', 'cancelled'] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];
export const GENERATION_STATUS_LABEL: Record<GenerationStatus, string> = {
  running: 'AI đang viết',
  done: 'Đã viết xong',
  failed: 'Lỗi',
  cancelled: 'Đã hủy',
};

export interface GenerationResponse {
  id: string;
  mode: 'write' | 'variant';
  status: GenerationStatus;
  /** What the AI task is doing now, e.g. which AI is writing. */
  progress: string | null;
  taskId: string;
  fromItemId: string | null;
  fromVersion: number | null;
  productAssetIds: string[];
  sourceAssetIds: string[];
  brief: string | null;
  tone: string | null;
  /** The version the result was saved as. */
  version: number | null;
  warnings: string[];
  costUsd: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdByName: string;
  createdAt: string;
  finishedAt: string | null;
}

// ------------------------------------------------------------------------- image processing

/**
 * Image processing on a Media Worker (spec Part 13 and Part 26): one source image becomes one new
 * image item per chosen size, each with a first version that names the image (and logo) it came
 * from, so it is approved like any other content. The image's rights are checked before any work
 * is queued.
 */
export const processImageSchema = workerJobInputSchemas['media.image']
  .omit({ assetId: true })
  .extend({
    /** Only this worker; null lets any worker that can process images take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  });
export type ProcessImage = z.input<typeof processImageSchema>;

export const processVideoSchema = mediaVideoObject
  .omit({ assetId: true, voiceVersion: true })
  .extend({
    /** Only this worker; null lets any worker that can process video take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .refine(endAfterStart, {
    message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu',
    path: ['endSec'],
  })
  .refine(subtitleHasItsCover, SUBTITLE_NEEDS_COVER);
export type ProcessVideo = z.input<typeof processVideoSchema>;

export interface MediaJobResponse {
  id: string;
  kind: 'media.image' | 'media.video';
  title: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  presets: ImagePreset[];
  logoAssetId: string | null;
  /** Video jobs: the voice-over laid over the video. */
  voiceItemId: string | null;
  deviceName: string | null;
  errorMessage: string | null;
  /** A waiting job no worker can take yet: what has to be done first (update the Worker). */
  waitingNote: string | null;
  cancelRequested: boolean;
  createdByName: string;
  createdAt: string;
  finishedAt: string | null;
  outputs: {
    /** A size, or 'cover' for a video job's cover picture. */
    preset: ImagePreset | 'cover';
    kind: 'image' | 'video';
    itemId: string;
    title: string;
    status: ItemStatus;
  }[];
}

export interface MediaJobsResponse {
  jobs: MediaJobResponse[];
  /** Workers that say they can do this kind of job now. */
  workers: { id: string; name: string; online: boolean }[];
}

/** Asks a worker to find the text printed in a video (old subtitles, a watermark). */
export const findTextSchema = z
  .object({
    /** Only this worker; null lets any worker that can search take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .strict();
export type FindText = z.input<typeof findTextSchema>;

/** A search for printed text in a video, and the areas to cover it found. */
export interface TextSearchResponse {
  id: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  deviceName: string | null;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
  /** Areas to cover, strongest first; null until the search is done. */
  covers: VideoCover[] | null;
  /**
   * What the AI read in each of `covers`, in the same order, '' where it read nothing (Sprint 97):
   * a worker without the reader reads nothing.
   */
  texts: string[] | null;
  /**
   * When old text shows in the video and whether it is hard to erase there (Sprint 105), for
   * telling clean scenes from hard ones; null until the search is done.
   */
  spans: TextSpan[] | null;
  /**
   * Text the search read unsurely (Sprint 114): areas the person may tick to cover too, with what
   * was read in each; null until the search is done.
   */
  maybeCovers: VideoCover[] | null;
  maybeTexts: string[] | null;
}
export interface TextSearchesResponse {
  /** The latest search of this video, if any. */
  search: TextSearchResponse | null;
  /** Workers that say they can search now. */
  workers: { id: string; name: string; online: boolean }[];
}

/**
 * Assembling a video (Sprint 61, skill vid.assemble): parts of one or several videos of the
 * library laid end to end, with an audio of the library as music under them. The result is one
 * new video item in draft, traced to every video and the music it was made from.
 */
export const assembleVideoSchema = mediaAssembleObject.omit({ voiceVersion: true }).extend({
  /** Only this worker; null lets any worker that can assemble take it. */
  targetDeviceId: z.uuid().nullable().default(null),
});
export type AssembleVideo = z.input<typeof assembleVideoSchema>;

/** Variants of one assembly made at once (Sprint 66): the fewest that make sense, the most allowed. */
export const ASSEMBLE_VARIANTS = { min: 2, max: 8 } as const;
/**
 * Several variants of one assembled video, to try as advertisements (skill vid.variants): the
 * assembly as it would be made alone, and what changes from one variant to the next. Every
 * combination of the changes is one variant. An empty list changes nothing.
 */
export const assembleVariantsSchema = assembleVideoSchema.extend({
  variants: z
    .object({
      /** Parts (their place in `clips`, from 0) that each open a variant: the part moves to the front. */
      openings: z.array(z.number().int().min(0)).max(ASSEMBLE_LIMITS.clipsMax).default([]),
      /** Calls to action: each is the text at the end of a variant. */
      endTexts: z
        .array(z.string().trim().min(1).max(ASSEMBLE_LIMITS.textMaxChars))
        .max(ASSEMBLE_VARIANTS.max)
        .default([]),
      /** Voices: each is the voice-over of a variant (null: a variant without a voice). */
      voiceItemIds: z.array(z.uuid().nullable()).max(ASSEMBLE_VARIANTS.max).default([]),
    })
    .strict(),
});
export type AssembleVariants = z.input<typeof assembleVariantsSchema>;
export interface AssemblyVariantsResponse {
  /** One assembly a variant, in the order they were made. */
  assemblies: AssemblyResponse[];
}

/** One variant: the assembly to make, and what sets it apart (for its name and the audit trail). */
export interface AssemblyVariant {
  video: z.output<typeof assembleVideoSchema>;
  opening: number | null;
  endText: string | null;
  /** `undefined`: the voice of the assembly is kept. */
  voiceItemId: string | null | undefined;
}

/**
 * The variants a request asks for, or the reason (for the person) it cannot be made. A list given
 * twice the same value counts once.
 */
export function assemblyVariants(
  input: z.output<typeof assembleVariantsSchema>,
): AssemblyVariant[] | string {
  const { variants, ...base } = input;
  const openings = [...new Set(variants.openings)];
  const endTexts = [...new Set(variants.endTexts)];
  const voices = [...new Set(variants.voiceItemIds)];
  const beyond = openings.find((i) => i >= base.clips.length);
  if (beyond !== undefined) return `Không có đoạn ${beyond + 1} để làm cảnh mở đầu.`;
  const total = (openings.length || 1) * (endTexts.length || 1) * (voices.length || 1);
  if (total < ASSEMBLE_VARIANTS.min)
    return 'Chọn ít nhất hai cách khác nhau (cảnh mở đầu, chữ cuối video hoặc giọng đọc) để có từ hai biến thể.';
  if (total > ASSEMBLE_VARIANTS.max)
    return `Các lựa chọn cho ra ${total} biến thể, nhiều hơn mức tối đa ${ASSEMBLE_VARIANTS.max}. Bớt lựa chọn đi.`;
  const end = base.texts.findIndex((t) => t.when === 'end');
  if (endTexts.length && end < 0 && base.texts.length >= ASSEMBLE_LIMITS.textsMax)
    return `Đã có ${ASSEMBLE_LIMITS.textsMax} dòng chữ, không còn chỗ cho chữ cuối video.`;
  const out: AssemblyVariant[] = [];
  for (const opening of openings.length ? openings : [null])
    for (const endText of endTexts.length ? endTexts : [null])
      for (const voiceItemId of voices.length ? voices : [undefined]) {
        const clips =
          opening === null
            ? base.clips
            : [base.clips[opening]!, ...base.clips.filter((_, i) => i !== opening)];
        const texts =
          endText === null
            ? base.texts
            : end >= 0
              ? base.texts.map((t, i) => (i === end ? { ...t, text: endText } : t))
              : [
                  ...base.texts,
                  { text: endText, when: 'end' as const, position: 'bottom' as const, seconds: 3 },
                ];
        out.push({
          video: {
            ...base,
            clips,
            texts,
            ...(voiceItemId === undefined ? {} : { voiceItemId }),
          },
          opening,
          endText,
          voiceItemId,
        });
      }
  return out;
}

export interface AssemblyResponse {
  id: string;
  title: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  deviceName: string | null;
  errorMessage: string | null;
  cancelRequested: boolean;
  createdAt: string;
  finishedAt: string | null;
  /** The parts, with the title of each video as it is now (null: the video is gone). */
  clips: { assetId: string; title: string | null; startSec: number; endSec: number | null }[];
  musicAssetId: string | null;
  /** The voice-over laid over it (an audio item), if any. */
  voiceItemId: string | null;
  transition: AssembleTransition;
  /** How many texts are printed on it. */
  texts: number;
  /** The still pictures before the first part and after the last (Sprint 103). */
  intro: AssembleStill | null;
  outro: AssembleStill | null;
  /** Why a waiting assembly is not taken: no Worker here knows what it asks for yet. */
  waitingNote: string | null;
  /** The video made, once the worker has sent it. */
  output: { itemId: string; title: string; status: ItemStatus } | null;
}
export interface AssembliesResponse {
  /** The latest assemblies of this company, newest first. */
  assemblies: AssemblyResponse[];
  /** Workers that say they can assemble now. */
  workers: { id: string; name: string; online: boolean }[];
}

/** Splitting a video into scenes (Sprint 58). */
export const analyzeVideoSchema = z
  .object({
    /** Only this worker; null lets any worker that can analyse take it. */
    targetDeviceId: z.uuid().nullable().default(null),
  })
  .strict();
export type AnalyzeVideo = z.input<typeof analyzeVideoSchema>;

/** An analysis of a video: its scenes, and the sheet with one picture of each. */
export interface VideoAnalysisResponse {
  id: string;
  status: WorkerJobStatus;
  progress: number;
  progressNote: string | null;
  deviceName: string | null;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
  /** Null until the analysis is done. */
  durationSec: number | null;
  /** The scenes in order, in seconds of the video; null until the analysis is done. */
  scenes: { start: number; end: number }[] | null;
  /**
   * The sheet of pictures, an image item of the library: scene n is in row floor(n / cols),
   * column n % cols. Null until done, or when the item was deleted.
   */
  sheet: { itemId: string; cols: number; rows: number; cellW: number; cellH: number } | null;
  /**
   * What an AI that looks at pictures wrote about the scenes (Sprint 59): one text per scene, in
   * order, and a summary of the video. Null until someone asks for it.
   */
  notes: { scenes: string[]; summary: string; model: string; at: string } | null;
}

/** Limits of describing scenes: letters per scene and for the summary, the sheet's largest file. */
export const SCENE_NOTE_LIMITS = {
  sceneMax: 300,
  summaryMax: 600,
  sheetMaxBytes: 4 * 1024 * 1024,
} as const;

/** What the AI is told when it describes the scenes of a video. */
export const SCENE_NOTE_RULES =
  'Bạn mô tả các cảnh của một video bán hàng cho người dựng video. Chỉ tả những gì nhìn thấy rõ trong ảnh: người, vật, hành động, chữ in trên hình. Không đoán tên thương hiệu, giá hay công dụng nếu không thấy trong ảnh. Viết tiếng Việt, mỗi cảnh một câu ngắn. Vào thẳng nội dung, không mở đầu bằng “Cảnh một”, “Cảnh 2” hay số thứ tự của cảnh. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';

/** The request sent with the sheet of pictures: how the sheet is laid out and what to answer. */
export function sceneNotePrompt(
  scenes: readonly { start: number; end: number }[],
  sheet: { cols: number; rows: number },
): string {
  const clock = (t: number) =>
    `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const list = scenes.map((s, i) => `Cảnh ${i + 1}: ${clock(s.start)}–${clock(s.end)}`).join('\n');
  return `Ảnh đính kèm là một bảng gồm ${scenes.length} ô ảnh, xếp từ trái sang phải rồi từ trên xuống dưới, ${sheet.cols} ô một hàng. Ô thứ n là một khung hình của cảnh n trong video.\n${list}\nTrả lời đúng dạng: {"scenes": ["mô tả cảnh 1", "mô tả cảnh 2", …], "summary": "một hai câu về cả video"}. Mảng "scenes" phải có đúng ${scenes.length} phần tử, theo thứ tự cảnh.`;
}

/**
 * The AI's answer as descriptions: the first JSON object in it, with exactly one text per scene.
 * Throws with a reason a person can read when the answer cannot be used.
 */
export function parseSceneNotes(
  answer: string,
  count: number,
): { scenes: string[]; summary: string } {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const o = raw as { scenes?: unknown; summary?: unknown };
  if (!Array.isArray(o.scenes) || o.scenes.some((x) => typeof x !== 'string'))
    throw new Error('AI không trả về danh sách mô tả cảnh');
  if (o.scenes.length !== count)
    throw new Error(`AI mô tả ${o.scenes.length} cảnh trong khi video có ${count} cảnh`);
  const tidy = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max);
  const scenes = (o.scenes as string[]).map((t) => tidy(t, SCENE_NOTE_LIMITS.sceneMax));
  if (scenes.some((t) => !t)) throw new Error('AI bỏ trống mô tả của một cảnh');
  return {
    scenes,
    summary: typeof o.summary === 'string' ? tidy(o.summary, SCENE_NOTE_LIMITS.summaryMax) : '',
  };
}

/** An assembly an AI proposes from the described scenes of a video (Sprint 67). */
export const ASSEMBLY_DRAFT = { goalMax: 300, secMin: 5, secMax: 180, secDefault: 20 } as const;
export const assemblyDraftSchema = z
  .object({
    /** What the video is for, in the person's words (may be empty). */
    goal: z.string().trim().max(ASSEMBLY_DRAFT.goalMax).default(''),
    /** The longest the proposed video may be, in seconds. */
    maxSec: z
      .number()
      .min(ASSEMBLY_DRAFT.secMin)
      .max(ASSEMBLY_DRAFT.secMax)
      .default(ASSEMBLY_DRAFT.secDefault),
  })
  .strict();
export type AssemblyDraftInput = z.input<typeof assemblyDraftSchema>;

/** What the AI is told when it proposes an assembly. */
export const ASSEMBLY_DRAFT_RULES =
  'Bạn là người dựng video bán hàng ngắn cho mạng xã hội. Từ danh sách các cảnh của một video (đã có mô tả), hãy chọn những cảnh nên dùng và xếp thứ tự: cảnh đầu tiên phải gây chú ý ngay, cảnh cuối là lúc kêu gọi hành động. Khi cảnh có ghi mức chữ cũ, ưu tiên cảnh "Sạch" (không có chữ cũ) và "Dễ che" (chữ trên nền trơn, xóa sạch), tránh cảnh "Khó che" (chữ đè lên tay, sản phẩm) trừ khi không còn cảnh nào khác cho ý đó. Chỉ dùng số của những cảnh có trong danh sách, mỗi cảnh nhiều nhất một lần. Chữ mở đầu và chữ kêu gọi viết tiếng Việt, ngắn (dưới 60 ký tự), chỉ dựa trên những gì các mô tả nói tới: không bịa giá, khuyến mãi, tên thương hiệu hay công dụng. Trả lời bằng đúng một đối tượng JSON, không thêm chữ nào khác.';

/** The request: the scenes with their descriptions, the goal and the length to keep to. */
export function assemblyDraftPrompt(
  scenes: readonly { start: number; end: number }[],
  notes: { scenes: readonly string[]; summary: string },
  goal: string,
  maxSec: number,
  /** How cleanly each scene's old text can be taken out (Sprint 105), when the video was searched. */
  levels?: readonly TextLevel[] | null,
): string {
  const sec = (n: number) => Math.round(n * 10) / 10;
  const LEVEL: Record<TextLevel, string> = {
    clean: 'Sạch',
    easy: 'Dễ che',
    hard: 'Khó che',
  };
  const list = scenes
    .map(
      (s, i) =>
        `Cảnh ${i + 1} (${sec(s.end - s.start)} giây${levels?.[i] ? `, chữ cũ: ${LEVEL[levels[i]!]}` : ''}): ${notes.scenes[i] ?? ''}`,
    )
    .join('\n');
  return `Video có ${scenes.length} cảnh.${notes.summary ? ` Tóm tắt: ${notes.summary}` : ''}\n${list}\nMục tiêu của người dùng: ${goal || 'video ngắn giới thiệu sản phẩm'}.\nTổng độ dài các cảnh được chọn không quá ${maxSec} giây.\nTrả lời đúng dạng: {"scenes": [số cảnh theo thứ tự dựng], "startText": "chữ mở đầu hoặc chuỗi rỗng", "endText": "chữ kêu gọi cuối video hoặc chuỗi rỗng", "title": "tên video", "why": "một hai câu vì sao chọn và xếp như vậy"}.`;
}

/** What is taken from the AI's answer: the scenes to use in order (from 0), the texts and the reason. */
export interface AssemblyDraft {
  order: number[];
  startText: string;
  endText: string;
  title: string;
  why: string;
  /** Scenes the AI chose that were left out to keep to the length. */
  dropped: number;
  totalSec: number;
}

/**
 * The AI's answer as a proposal: the first JSON object in it. Scenes it names twice count once;
 * scenes too short to be a part are left out; scenes at the end are dropped until the whole keeps
 * to `maxSec` (one scene always stays). Throws with a reason a person can read when the answer
 * cannot be used.
 */
export function parseAssemblyDraft(
  answer: string,
  scenes: readonly { start: number; end: number }[],
  maxSec: number,
): AssemblyDraft {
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
  if (!Array.isArray(o.scenes) || o.scenes.some((x) => !Number.isInteger(x)))
    throw new Error('AI không trả về danh sách số cảnh');
  const named = o.scenes as number[];
  const unknown = named.find((n) => n < 1 || n > scenes.length);
  if (unknown !== undefined)
    throw new Error(`AI chọn cảnh ${unknown} trong khi video có ${scenes.length} cảnh`);
  const length = (i: number) => scenes[i]!.end - scenes[i]!.start;
  const order = [...new Set(named.map((n) => n - 1))]
    .filter((i) => length(i) >= ASSEMBLE_LIMITS.clipMinSec)
    .slice(0, ASSEMBLE_LIMITS.clipsMax);
  if (!order.length) throw new Error('AI không chọn được cảnh nào dùng được');
  const total = () => order.reduce((n, i) => n + length(i), 0);
  let dropped = 0;
  while (order.length > 1 && total() > maxSec) {
    order.pop();
    dropped++;
  }
  const tidy = (t: unknown, max: number) =>
    typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  return {
    order,
    startText: tidy(o.startText, ASSEMBLE_LIMITS.textMaxChars),
    endText: tidy(o.endText, ASSEMBLE_LIMITS.textMaxChars),
    title: tidy(o.title, 160),
    why: tidy(o.why, SCENE_NOTE_LIMITS.summaryMax),
    dropped,
    totalSec: Math.round(total() * 10) / 10,
  };
}

/** A proposed assembly, ready to fill the assembly form; nothing is queued or saved. */
export interface AssemblyDraftResponse {
  title: string | null;
  /** The parts in order; `scene` is the number of the scene (from 1) each is. */
  clips: { assetId: string; startSec: number; endSec: number | null; scene: number }[];
  texts: z.output<typeof assembleVideoSchema>['texts'];
  why: string;
  totalSec: number;
  dropped: number;
  model: string;
}

export interface VideoAnalysesResponse {
  /** The latest analysis of this video, if any. */
  analysis: VideoAnalysisResponse | null;
  /** Workers that say they can analyse now. */
  workers: { id: string; name: string; online: boolean }[];
}

// ------------------------------------------------------------------------------- voice-over

/**
 * AI voice-over (spec Part 12): a text item's current version is read aloud by a cloud voice and
 * saved as a new audio item, which is approved like any other content before it is used. Vietnamese
 * voice-overs alternate between a lively female and a confident young male voice when the voice is
 * left on auto, so a channel does not use one voice for everything.
 */
/**
 * The speaking styles Azure lists for its Vietnamese MAI-Voice voices (Microsoft Learn, "MAI-Voice
 * in Azure Speech", read 2026-12-03; the voices are in public preview there).
 */
export const AZURE_VOICE_STYLES = [
  'narrator',
  'educational',
  'agent',
  'customer_call_center',
  'audiobook',
  'neutral',
] as const;
export type AzureVoiceStyle = (typeof AZURE_VOICE_STYLES)[number];
export const AZURE_VOICE_STYLE_LABEL: Record<AzureVoiceStyle, string> = {
  narrator: 'Người dẫn chuyện',
  educational: 'Giảng giải, hướng dẫn',
  agent: 'Trợ lý, tư vấn',
  customer_call_center: 'Tổng đài chăm sóc khách hàng',
  audiobook: 'Đọc sách',
  neutral: 'Trung tính',
};
export const VOICES = [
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
export type Voice = (typeof VOICES)[number];
export const VOICE_INFO: Record<
  Voice,
  /**
   * `azure` is the voice's name at Azure Speech; such a voice reads Vietnamese only. `styles` are
   * the speaking styles Azure lists for the voice (Sprint 86); a voice without them cannot be told
   * how to read.
   */
  {
    label: string;
    gender: 'female' | 'male';
    azure?: string;
    styles?: readonly AzureVoiceStyle[];
    /**
     * A voice of ElevenLabs (Sprint 117): `id` is a voice of the ElevenLabs default library; a voice
     * with a `secret` is the tenant's own when it keeps a voice id in the Secret Vault under that
     * name (for example a Vietnamese voice added from the Voice Library). It reads any language.
     */
    eleven?: { id: string; secret?: string };
  }
> = {
  nova: { label: 'Nova (nữ, sôi nổi)', gender: 'female' },
  coral: { label: 'Coral (nữ, ấm áp)', gender: 'female' },
  shimmer: { label: 'Shimmer (nữ, nhẹ nhàng)', gender: 'female' },
  onyx: { label: 'Onyx (nam, trầm chắc)', gender: 'male' },
  ash: { label: 'Ash (nam trẻ, tự tin)', gender: 'male' },
  echo: { label: 'Echo (nam, rõ ràng)', gender: 'male' },
  'azure-hoaimy': {
    label: 'HoaiMy (nữ, tiếng Việt chuẩn, Azure)',
    gender: 'female',
    azure: 'vi-VN-HoaiMyNeural',
  },
  'azure-namminh': {
    label: 'NamMinh (nam, tiếng Việt chuẩn, Azure)',
    gender: 'male',
    azure: 'vi-VN-NamMinhNeural',
  },
  'azure-mai-grant': {
    label: 'Grant (nam, tiếng Việt biểu cảm, Azure MAI-Voice, bản thử nghiệm)',
    gender: 'male',
    azure: 'vi-VN-Grant:MAI-Voice-2.1',
    styles: ['narrator', 'educational', 'agent', 'customer_call_center', 'neutral'],
  },
  'azure-mai-harper': {
    label: 'Harper (nữ, tiếng Việt biểu cảm, Azure MAI-Voice, bản thử nghiệm)',
    gender: 'female',
    azure: 'vi-VN-Harper:MAI-Voice-2.1',
    styles: ['audiobook', 'neutral'],
  },
  'eleven-nu': {
    label: 'ElevenLabs-nữ (cô gái trẻ, hoạt ngôn)',
    gender: 'female',
    eleven: { id: 'cgSgspJ2msm6clMCkdW9', secret: 'elevenlabs.voice_nu' },
  },
  'eleven-nam': {
    label: 'ElevenLabs-nam (thanh niên, tự tin)',
    gender: 'male',
    eleven: { id: 'TX3LPaxmHKxFdv7VOQHJ', secret: 'elevenlabs.voice_nam' },
  },
  'eleven-nu-2': {
    label: 'ElevenLabs-nữ-2 (giọng nữ thứ hai của anh/chị)',
    gender: 'female',
    eleven: { id: 'FGY2WhTYpPnrIDTdsKH5', secret: 'elevenlabs.voice_nu_2' },
  },
  'eleven-nam-2': {
    label: 'ElevenLabs-nam-2 (giọng nam thứ hai của anh/chị)',
    gender: 'male',
    eleven: { id: 'bIHbv24MWmeRgasZH58o', secret: 'elevenlabs.voice_nam_2' },
  },
  'eleven-en-jessica': {
    label: 'Jessica (nữ trẻ, tươi vui, tiếng Anh, ElevenLabs)',
    gender: 'female',
    eleven: { id: 'cgSgspJ2msm6clMCkdW9' },
  },
  'eleven-en-liam': {
    label: 'Liam (nam trẻ, tự tin, tiếng Anh, ElevenLabs)',
    gender: 'male',
    eleven: { id: 'TX3LPaxmHKxFdv7VOQHJ' },
  },
  'eleven-en-sarah': {
    label: 'Sarah (nữ, nhẹ nhàng, chuyên nghiệp, tiếng Anh, ElevenLabs)',
    gender: 'female',
    eleven: { id: 'EXAVITQu4vr4xnSDxMaL' },
  },
  'eleven-en-brian': {
    label: 'Brian (nam, trầm ấm, dẫn chuyện, tiếng Anh, ElevenLabs)',
    gender: 'male',
    eleven: { id: 'nPczCjzI2devNBz1zQrb' },
  },
  'eleven-en-charlie': {
    label: 'Charlie (nam, sôi nổi, giọng Úc, tiếng Anh, ElevenLabs)',
    gender: 'male',
    eleven: { id: 'IKne3meq5aSn9XLyUdCD' },
  },
  'eleven-en-laura': {
    label: 'Laura (nữ trẻ, năng động, tiếng Anh, ElevenLabs)',
    gender: 'female',
    eleven: { id: 'FGY2WhTYpPnrIDTdsKH5' },
  },
};
/**
 * ElevenLabs reads with its own voices (Sprint 117, asked by the owner: "cô gái hoạt ngôn và thanh
 * niên tự tin"). Its key is a secret of this fixed name; like Azure it has no AI Provider row, so
 * what it costs is in the audit record only.
 */
export const ELEVENLABS_SECRET_NAME = 'elevenlabs.api_key';
export const ELEVENLABS = {
  /**
   * The newest model (the owner's ElevenLabs page showed "Eleven v4 đã ra mắt", 12-06), and the
   * model that reads Vietnamese for sure, used when ElevenLabs refuses the newer one for this
   * account or language.
   */
  model: 'eleven_v4',
  fallbackModel: 'eleven_v3',
  /** "Natural" of the model's three stability settings; expressive yet steady. */
  stability: 0.5,
  similarityBoost: 0.75,
  /**
   * What is recorded as the cost: ElevenLabs bills in credits of a monthly plan (one a character
   * for this model), about USD 0.22 a thousand on the Creator plan. An estimate only.
   */
  usdPerMillionChars: 220,
  /** Lines read at the same time when dubbing (the lower plans take 2 to 5 at once). */
  parallel: 2,
  retries: 4,
  retryFactor: 8,
  format: { mp3: 'mp3_44100_128', pcm: 'pcm_24000' },
} as const;
/**
 * How an OpenAI voice can be told to read (Sprint 86, after the owner said a dubbed video had no
 * style): the text is sent as the voice's instructions. A person may also write their own.
 */
export const VOICE_STYLE_PRESETS = [
  {
    key: 'sales',
    label: 'Bán hàng sôi nổi',
    text: 'Đọc bằng tiếng Việt giọng chuẩn, sôi nổi, nhiệt tình và nhanh gọn như người bán hàng livestream đang giới thiệu sản phẩm. Nhấn mạnh ưu điểm, giọng tươi vui, lên giọng ở lời kêu gọi mua.',
  },
  {
    key: 'review',
    label: 'Review thân thiện',
    text: 'Đọc bằng tiếng Việt giọng chuẩn, thân thiện và gần gũi như một người bạn đang chia sẻ trải nghiệm dùng sản phẩm. Tự nhiên, chân thật, không đọc như quảng cáo.',
  },
  {
    key: 'story',
    label: 'Kể chuyện nhẹ nhàng',
    text: 'Đọc bằng tiếng Việt giọng chuẩn, chậm rãi, ấm áp và truyền cảm như người kể chuyện. Ngắt nghỉ rõ, giọng trầm và êm.',
  },
  {
    key: 'expert',
    label: 'Chuyên gia tin cậy',
    text: 'Đọc bằng tiếng Việt giọng chuẩn, điềm tĩnh, chắc chắn và rõ ràng như một chuyên gia đang giải thích. Nhịp vừa phải, nhấn vào con số và lợi ích.',
  },
] as const;
/**
 * Azure Speech reads Vietnamese with native voices (Sprint 80). Its key is a secret of this fixed
 * name; the price is that of standard neural voices, read 2026-12-02.
 */
export const AZURE_SPEECH_SECRET_NAME = 'azure.speech_key';
export const AZURE_SPEECH = {
  model: 'azure-neural-tts',
  /**
   * The MAI-Voice voices (Sprint 86). Azure's price page showed no figure for them on 2026-12-03,
   * so what such a reading cost is recorded at the neural price and may be too low.
   */
  maiModel: 'azure-mai-voice-2.1',
  usdPerMillionChars: 15,
  /** Lines read at the same time when dubbing (a free resource takes 20 requests a minute). */
  parallel: 2,
  /** A refusal for too many requests is waited out this many times, longer each time. */
  retries: 4,
  retryFactor: 8,
  format: { mp3: 'audio-24khz-96kbitrate-mono-mp3', pcm: 'raw-24khz-16bit-mono-pcm' },
} as const;
/**
 * The request Azure Speech takes: the text in SSML, read by one voice at a pace, and in a speaking
 * style for the voices that have them.
 */
export function azureSsml(
  voiceName: string,
  text: string,
  speed = 1,
  style: AzureVoiceStyle | null = null,
): string {
  const esc = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
  const pct = Math.round((speed - 1) * 100);
  const paced = pct === 0 ? esc : `<prosody rate="${pct > 0 ? '+' : ''}${pct}%">${esc}</prosody>`;
  if (!style)
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="${voiceName}">${paced}</voice></speak>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="vi-VN"><voice name="${voiceName}"><mstts:express-as style="${style}">${paced}</mstts:express-as></voice></speak>`;
}
/**
 * The speaking style to ask Azure for: the one given when the voice has it, else none. A voice of
 * OpenAI takes the style as words instead.
 */
export function azureStyleOf(voice: Voice, style: string | null): AzureVoiceStyle | null {
  const styles = VOICE_INFO[voice].styles;
  return styles && style && (styles as readonly string[]).includes(style)
    ? (style as AzureVoiceStyle)
    : null;
}
/** What is wrong with a style for a voice, or null: an Azure voice with styles takes only those. */
export function voiceStyleProblem(voice: Voice | 'auto', style: string | null): string | null {
  if (voice === 'auto' || !style) return null;
  const info = VOICE_INFO[voice];
  if (!info.azure) return null;
  // The older Azure voices have no styles: what is given is left out, as before Sprint 86.
  if (!info.styles) return null;
  if (!(info.styles as readonly string[]).includes(style))
    return `Giọng ${info.label.split(' ')[0]} chỉ có các phong cách: ${info.styles.join(', ')}`;
  return null;
}
/**
 * A voice that reads in its own way and takes no words of style: the older Azure voices, and the
 * ElevenLabs voices (Sprint 117), whose style is the voice itself.
 */
export function voiceHasFixedStyle(voice: Voice): boolean {
  const info = VOICE_INFO[voice];
  return (!!info.azure && !info.styles) || !!info.eleven;
}
const styleChecked = (v: { voice: Voice | 'auto'; style: string | null }, ctx: z.RefinementCtx) => {
  const problem = voiceStyleProblem(v.voice, v.style);
  if (problem) ctx.addIssue({ code: 'custom', path: ['style'], message: problem });
};
/**
 * A one-run localization (Sprint 60). Its style is checked against its voice as for dubbing
 * (Sprint 89); the schema is here because the voices are.
 */
export const localizeSchema = localizeBaseSchema.superRefine((v, ctx) => {
  if (v.dub) styleChecked(v, ctx);
});
/** Takes turns between female and male voices. */
export const VOICE_AUTO = 'auto';
/** The order auto takes voices in: female and male in turn. */
export const VOICE_ROTATION: readonly Voice[] = ['nova', 'ash', 'coral', 'onyx', 'shimmer', 'echo'];
export const VOICEOVER_LIMITS = {
  /** Longest text one voice-over reads, in characters (the provider's own limit). */
  maxChars: 4096,
  /** Price used to record what a voice-over cost, in USD per million characters. */
  usdPerMillionChars: 15,
  model: 'gpt-4o-mini-tts',
  timeoutSec: 180,
} as const;
/** How each language sounds when no style is given. */
export const VOICE_DEFAULT_STYLE: Record<'vi' | 'en', string> = {
  vi: 'Đọc bằng tiếng Việt giọng chuẩn, tự nhiên, rõ ràng và cuốn hút như người dẫn chương trình bán hàng. Ngắt nghỉ đúng dấu câu.',
  en: 'Speak in natural, friendly American English, like a confident presenter. Clear and warm, not robotic.',
};

export const voiceoverSchema = z
  .object({
    voice: z.union([z.literal(VOICE_AUTO), z.enum(VOICES)]).default(VOICE_AUTO),
    /** 0.5 is half speed, 2 is twice as fast. */
    speed: z.number().min(0.5).max(2).default(1),
    /** How to read it (giọng, cảm xúc, nhịp); empty uses the language's default. */
    style: z.string().trim().max(300).nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
  })
  .strict()
  .superRefine(styleChecked);
export type VoiceoverInput = z.input<typeof voiceoverSchema>;

export interface VoiceoverResponse {
  itemId: string;
  title: string;
  voice: Voice;
  speed: number;
  chars: number;
  costUsd: number;
}

// ---------------------------------------------------------------- dubbing from subtitles

/**
 * A dubbed voice track (Sprint 56): every line of a ready subtitle is read aloud by a cloud voice
 * and laid at the time of its cue, as one audio item in draft. A video job then lays it over the
 * original sound or instead of it, like any voice-over.
 */
export const DUB_LIMITS = {
  /** Most lines one dub reads (one call to the voice service each). */
  maxCues: 300,
  maxChars: 12_000,
  /** Longest track, in seconds. */
  maxSec: 900,
  /** Samples a second of the track (what the voice service sends as raw sound). */
  sampleRate: 24_000,
  /** A line that does not fit before the next one is said at most this much faster. */
  maxSpeed: 1.5,
  /** Lines read at the same time. */
  parallel: 4,
} as const;

export const dubSubtitleSchema = z
  .object({
    voice: z.union([z.literal(VOICE_AUTO), z.enum(VOICES)]).default(VOICE_AUTO),
    /** How to read it (giọng, cảm xúc, nhịp); empty uses the language's default. */
    style: z.string().trim().max(300).nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
  })
  .strict()
  .superRefine(styleChecked);
export type DubSubtitleInput = z.input<typeof dubSubtitleSchema>;

export interface DubResponse {
  itemId: string;
  title: string;
  voice: Voice;
  /** Lines read. */
  lines: number;
  chars: number;
  costUsd: number;
  durationSec: number;
  /** Lines said faster to end before the next one. */
  hurried: number;
  /** Lines that begin late because the line before ran over. */
  late: number;
}

// ---------------------------------------------------------------------------- quality checks

/**
 * Automatic quality checks (spec Part 12: tự động kiểm tra chất lượng; M30 bảo vệ chính sách nền
 * tảng). They run on the current version before it is sent for review and again before approval.
 * An error blocks both; a warning is shown to the reviewer; info only explains what could not be
 * checked.
 */
export const QA_LEVELS = ['error', 'warning', 'info'] as const;
export type QaLevel = (typeof QA_LEVELS)[number];
export interface QaCheck {
  code: string;
  level: QaLevel;
  message: string;
}
export type QaStatus = 'pass' | 'warning' | 'fail';
export interface QaReport {
  status: QaStatus;
  version: number;
  checks: QaCheck[];
}
export const QA_STATUS_LABEL: Record<QaStatus, string> = {
  pass: 'Đạt',
  warning: 'Cần xem lại',
  fail: 'Chưa đạt',
};

/** Limits per platform used by the checks. Null means no limit is checked. */
export const PLATFORM_LIMITS: Record<
  Platform,
  {
    /** Longest text, in characters. */
    textMaxChars: number | null;
    /** Most hashtags allowed (error above), and the number above which reach usually drops. */
    hashtagsMax: number | null;
    hashtagsAdvised: number | null;
    /** Longest video, in seconds. */
    videoMaxSec: number | null;
    /** Width ÷ height the platform shows best, with the accepted range for images and videos. */
    ratio: { best: number; label: string; min: number; max: number } | null;
  }
> = {
  facebook: {
    textMaxChars: 63_206,
    hashtagsMax: null,
    hashtagsAdvised: 5,
    videoMaxSec: 240 * 60,
    ratio: null,
  },
  instagram: {
    textMaxChars: 2_200,
    hashtagsMax: 30,
    hashtagsAdvised: 10,
    videoMaxSec: 15 * 60,
    ratio: { best: 4 / 5, label: '4:5 hoặc 1:1 (Reels 9:16)', min: 9 / 16, max: 1.91 },
  },
  tiktok: {
    textMaxChars: 4_000,
    hashtagsMax: null,
    hashtagsAdvised: 6,
    videoMaxSec: 10 * 60,
    ratio: { best: 9 / 16, label: '9:16', min: 9 / 16, max: 9 / 16 },
  },
  youtube: {
    textMaxChars: 5_000,
    hashtagsMax: 15,
    hashtagsAdvised: 5,
    videoMaxSec: 12 * 3600,
    ratio: { best: 16 / 9, label: '16:9 (Shorts 9:16)', min: 9 / 16, max: 16 / 9 },
  },
  google: {
    textMaxChars: null,
    hashtagsMax: null,
    hashtagsAdvised: null,
    videoMaxSec: null,
    ratio: null,
  },
  website: {
    textMaxChars: null,
    hashtagsMax: null,
    hashtagsAdvised: null,
    videoMaxSec: null,
    ratio: null,
  },
  shopify: {
    textMaxChars: null,
    hashtagsMax: null,
    hashtagsAdvised: null,
    videoMaxSec: null,
    ratio: null,
  },
  email: {
    textMaxChars: null,
    hashtagsMax: null,
    hashtagsAdvised: null,
    videoMaxSec: null,
    ratio: null,
  },
  other: {
    textMaxChars: null,
    hashtagsMax: null,
    hashtagsAdvised: null,
    videoMaxSec: null,
    ratio: null,
  },
};

// ------------------------------------------------------------------- voice for each part (S109)

/**
 * A voice that fits an assembly made from several videos (Sprint 109): AI writes one line for each
 * part from what its scenes show, as long as the part lasts, and the lines are read at the time
 * each part shows in the assembled video. Nothing of the source videos' own speech is used.
 */
export const ASSEMBLY_SCRIPT = {
  goalMax: 300,
  /** Longest line a part may get, in characters. */
  lineMax: 400,
  /** A part shorter than this gets no line: there is no time to say anything. */
  minSec: 1.2,
  /** Scene descriptions given for one part, at most. */
  notesPerPart: 6,
} as const;
/** About how many characters are said in a second, by language (a calm, clear pace). */
export const SCRIPT_CHARS_PER_SEC: Record<SubtitleLanguage, number> = {
  vi: 14,
  en: 14,
  zh: 4.5,
  th: 10,
  id: 13,
  ms: 13,
  ko: 6,
  ja: 6,
  fr: 14,
  de: 13,
  es: 14,
};
const scriptSec = z
  .number()
  .min(0)
  .max(ASSEMBLE_LIMITS.totalMaxSec * 10);
export const assemblyScriptSchema = z
  .object({
    /** The parts of the assembly in order, as the form has them. */
    parts: z
      .array(
        z
          .object({
            assetId: z.uuid(),
            startSec: scriptSec.default(0),
            endSec: scriptSec.nullable().default(null),
          })
          .strict(),
      )
      .min(1)
      .max(ASSEMBLE_LIMITS.clipsMax),
    /** Seconds of the opening picture before the first part (Sprint 103), 0 when none. */
    introSec: z.number().min(0).max(ASSEMBLE_LIMITS.stillSecMax).default(0),
    /** The parts fade into each other, so each join is shorter by the fade. */
    fade: z.boolean().default(false),
    goal: z.string().trim().max(ASSEMBLY_SCRIPT.goalMax).default(''),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
  })
  .strict();
export type AssemblyScriptInput = z.input<typeof assemblyScriptSchema>;

/** Where one part's line goes in the assembled video, and how long it may be. */
export interface ScriptSlot {
  /** The part, from 0. */
  part: number;
  startSec: number;
  endSec: number;
  /** 0 for a part too short to say anything over. */
  maxChars: number;
}

/**
 * When each part shows in the assembled video: after the opening picture, each part right after
 * the one before, less the fade when parts fade into each other. Each line gets a little room at
 * both ends so it does not run into the next one.
 */
export function scriptSlots(
  lengths: readonly number[],
  introSec: number,
  transitionSec: number,
  language: SubtitleLanguage = 'vi',
): ScriptSlot[] {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  let at = introSec > 0 ? introSec - transitionSec : 0;
  return lengths.map((length, part) => {
    const start = Math.max(0, at);
    at = start + length - transitionSec;
    const room = length - transitionSec - 0.4;
    const maxChars =
      length < ASSEMBLY_SCRIPT.minSec || room <= 0
        ? 0
        : Math.min(
            ASSEMBLY_SCRIPT.lineMax,
            Math.max(8, Math.floor(room * SCRIPT_CHARS_PER_SEC[language])),
          );
    return { part, startSec: r1(start + 0.2), endSec: r1(start + length - 0.2), maxChars };
  });
}

export const ASSEMBLY_SCRIPT_RULES =
  'Bạn viết lời đọc cho video bán hàng ngắn trên mạng xã hội, ghép từ nhiều đoạn của nhiều video. Mỗi đoạn có một dòng lời đọc riêng, đọc đúng lúc đoạn đó hiện, nên lời phải nói về chính những gì đoạn đó cho thấy theo mô tả. Các dòng nối với nhau thành một mạch: dòng đầu gây chú ý, các dòng giữa nêu điểm đáng chú ý, dòng cuối kêu gọi hành động. Viết đúng ngôn ngữ được yêu cầu, câu tự nhiên như người dẫn bán hàng, mỗi dòng không dài quá số ký tự cho phép của đoạn đó (đoạn có 0 ký tự thì để chuỗi rỗng). Chỉ dựa trên mô tả cảnh, tên video và mục tiêu: không bịa giá, khuyến mãi, thông số, tên thương hiệu hay công dụng không có ở đó. Trả lời bằng đúng một đối tượng JSON dạng {"lines": ["...", "..."]}, đúng một chuỗi cho mỗi đoạn theo thứ tự, không thêm chữ nào khác.';

/** The request: each part with where its line goes, how long it may be, and what it shows. */
export function assemblyScriptPrompt(
  slots: readonly ScriptSlot[],
  parts: readonly { title: string; notes: readonly string[] }[],
  goal: string,
  language: SubtitleLanguage,
): string {
  const list = slots
    .map((s, i) => {
      const p = parts[i]!;
      const shows = p.notes.length ? p.notes.join(' / ') : 'không có mô tả cảnh';
      return `Đoạn ${i + 1} (${s.startSec}–${s.endSec} giây, tối đa ${s.maxChars} ký tự) từ video “${p.title.slice(0, 120)}”: ${shows}`;
    })
    .join('\n');
  return [
    `Ngôn ngữ lời đọc: ${language}.`,
    goal
      ? `Mục tiêu của video: ${goal}`
      : 'Mục tiêu của video: giới thiệu sản phẩm cho người xem mạng xã hội.',
    `Các đoạn theo thứ tự (${slots.length} đoạn):`,
    list,
  ].join('\n');
}

/** A line cut to its room at the last space (or punctuation) that fits. */
export function fitLine(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (max <= 0) return '';
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf(','), cut.lastIndexOf('.'));
  return (at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,]+$/, '');
}

/** The lines of the AI's answer, one per part, each cut to its room. */
export function parseAssemblyScript(answer: string, slots: readonly ScriptSlot[]): string[] {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const lines = (raw as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) throw new Error('AI không trả về danh sách lời đọc');
  const out = slots.map((s, i) =>
    fitLine(typeof lines[i] === 'string' ? lines[i] : '', s.maxChars),
  );
  if (out.every((l) => !l)) throw new Error('AI không viết được dòng lời đọc nào');
  return out;
}

export interface AssemblyScriptResponse {
  lines: (ScriptSlot & { text: string })[];
  language: SubtitleLanguage;
  model: string;
}

/** Reading the lines (written by AI and checked by a person) into one voice track. */
export const assemblyVoiceSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            startSec: scriptSec,
            endSec: scriptSec,
            text: z.string().trim().max(ASSEMBLY_SCRIPT.lineMax),
          })
          .strict(),
      )
      .min(1)
      .max(ASSEMBLE_LIMITS.clipsMax),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
    voice: z.union([z.literal(VOICE_AUTO), z.enum(VOICES)]).default(VOICE_AUTO),
    style: z.string().trim().max(300).nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
    /** The videos the parts come from, kept as the sources of the voice track. */
    sourceAssetIds: z.array(z.uuid()).max(ASSEMBLE_LIMITS.clipsMax).default([]),
  })
  .strict()
  .superRefine(styleChecked)
  .refine((v) => v.lines.some((l) => l.text), {
    message: 'Chưa có dòng lời đọc nào',
    path: ['lines'],
  })
  .refine(
    (v) => {
      const said = v.lines.filter((l) => l.text);
      return said.every((l, i) => i === 0 || l.startSec >= said[i - 1]!.startSec);
    },
    {
      message: 'Các dòng phải theo thứ tự thời gian',
      path: ['lines'],
    },
  )
  .refine((v) => v.lines.every((l) => !l.text || l.endSec > l.startSec), {
    message: 'Mỗi dòng phải kết thúc sau khi bắt đầu',
    path: ['lines'],
  })
  .refine((v) => !v.voice.startsWith('azure-') || v.language === 'vi', {
    message: 'Giọng của Azure chỉ đọc tiếng Việt: hãy chọn giọng khác cho ngôn ngữ này',
    path: ['voice'],
  });
export type AssemblyVoiceInput = z.input<typeof assemblyVoiceSchema>;

// ------------------------------------------------------------ AI dựng video (Sprint 110)

/**
 * A whole video from a folder of videos, script first (Sprint 110): AI writes the lines to read,
 * then picks for each line the scenes of any video that show what it says. Each line is read
 * aloud first and its scenes are cut to the time it takes, so the voice always matches the picture.
 */
export const STORYBOARD = {
  videosMax: 20,
  goalMax: 300,
  /** Lines of a script. */
  linesMin: 2,
  linesMax: 8,
  /** The longest line, in characters. */
  lineMax: 160,
  /** Scenes one line may show. */
  scenesPerLine: 3,
  /** Scenes shown in all: each one part of the assembly. */
  picksMax: ASSEMBLE_LIMITS.clipsMax,
  /** Scenes given to the AI to choose from, and the shortest worth showing. */
  scenesMax: 80,
  sceneMinSec: 0.8,
  targetSecMin: 10,
  targetSecMax: 90,
  targetSecDefault: 30,
  /** Picture before a line is read, and after it (more after the last one). */
  leadSec: 0.15,
  tailSec: 0.2,
  endSec: 0.8,
} as const;
/**
 * How a script is read when no style is chosen (Sprint 110): as one flowing narration, not as
 * separate sentences, since each line is read on its own.
 */
export const STORYBOARD_VOICE_STYLE: Record<'vi' | 'en', string> = {
  vi: 'Đọc bằng tiếng Việt giọng chuẩn như người dẫn quảng cáo đang kể liền một mạch: giọng ấm, tự nhiên, nhịp đều và hơi nhanh, nối câu mượt, không ngắt nghỉ dài, không lên giọng hay xuống giọng gượng ép ở đầu và cuối câu.',
  en: 'Speak like a warm, natural ad narrator telling one flowing story: steady, slightly brisk pace, smooth links between sentences, no long pauses, no forced rise or fall at the start and end of each sentence.',
};
/**
 * What the voice is told about the line before and after (Sprint 110), so a script read line by
 * line still sounds like one narration.
 */
export function storyboardLineHint(
  lines: readonly string[],
  i: number,
  language: 'vi' | 'en',
): string {
  const before = lines[i - 1];
  const last = i === lines.length - 1;
  if (language === 'en')
    return [
      `This is sentence ${i + 1} of ${lines.length} of one continuous ad narration.`,
      before
        ? `It follows: "${before}". Carry on from it naturally, without starting afresh.`
        : 'It opens the narration: catch attention.',
      last ? 'It ends the narration: close warmly.' : 'More follows: do not sound finished.',
    ].join(' ');
  return [
    `Đây là câu ${i + 1}/${lines.length} của một lời quảng cáo liền mạch.`,
    before
      ? `Câu ngay trước là: “${before}”. Đọc nối tiếp tự nhiên, không như bắt đầu lại.`
      : 'Đây là câu mở đầu: gây chú ý.',
    last
      ? 'Đây là câu kết: kết thúc ấm áp, dứt khoát.'
      : 'Còn câu tiếp theo: đừng đọc như đã kết thúc.',
  ].join(' ');
}

export const storyboardSchema = z
  .object({
    /** The videos to choose scenes from, e.g. those of a folder. */
    assetIds: z
      .array(z.uuid())
      .min(1, 'Chọn ít nhất một video')
      .max(STORYBOARD.videosMax, `Tối đa ${STORYBOARD.videosMax} video`),
    goal: z.string().trim().max(STORYBOARD.goalMax).default(''),
    targetSec: z
      .number()
      .int()
      .min(STORYBOARD.targetSecMin)
      .max(STORYBOARD.targetSecMax)
      .default(STORYBOARD.targetSecDefault),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
  })
  .strict();
export type StoryboardInput = z.input<typeof storyboardSchema>;

/** A scene the AI may choose, as numbered for it (`ref`, from 0) and as the form needs it. */
export interface StoryboardScene {
  ref: number;
  assetId: string;
  /** The scene's place in its video, from 0. */
  scene: number;
  start: number;
  end: number;
  note: string;
  /** How cleanly it can be used (old text); null when the video was not searched for text. */
  level: TextLevel | null;
}
export interface StoryboardLine {
  text: string;
  /** The scenes shown while it is read (their `ref`), in order. */
  scenes: number[];
}
export interface StoryboardResponse {
  lines: StoryboardLine[];
  /** Every scene the AI could choose from, to swap one. */
  scenes: StoryboardScene[];
  /** Videos left out, and why. */
  skipped: { assetId: string; title: string; reason: string }[];
  language: SubtitleLanguage;
  model: string;
}

export const STORYBOARD_RULES =
  'Bạn là biên tập viên video bán hàng ngắn trên mạng xã hội. Bạn nhận danh sách các cảnh có sẵn (lấy từ nhiều video của cùng một sản phẩm), mỗi cảnh có số, độ dài, mức chữ cũ và mô tả. Hãy viết kịch bản lời đọc trước: văn nói tự nhiên như người dẫn bán hàng đang kể, các câu ngắn gọn, dễ đọc thành tiếng, nối với nhau bằng từ nối để nghe liền một mạch (không liệt kê rời rạc): câu đầu gây chú ý ngay, các câu giữa nêu điểm mạnh nhìn thấy được trong cảnh, câu cuối kêu gọi mua hoặc xem thêm. Không dùng biểu tượng cảm xúc, dấu #, ký hiệu hay chữ viết tắt khó đọc; số viết sao cho đọc lên rõ ràng. Rồi với mỗi câu, chọn 1 đến 3 cảnh cho thấy đúng điều câu đó nói, theo thứ tự hiện. Ưu tiên cảnh "Sạch" rồi "Dễ che", chỉ dùng cảnh "Khó che" khi không còn cảnh nào hợp; không dùng một cảnh hai lần; tổng số cảnh không quá số được phép. Viết đúng ngôn ngữ được yêu cầu. Chỉ dựa trên mô tả cảnh, tên video và mục tiêu: không bịa giá, khuyến mãi, thông số, tên thương hiệu hay công dụng không có ở đó. Trả lời bằng đúng một đối tượng JSON dạng {"lines": [{"text": "...", "scenes": [số cảnh, ...]}]}, không thêm chữ nào khác.';

/** The request: the length to aim for, the goal, and every scene with its number. */
export function storyboardPrompt(
  videos: readonly { title: string }[],
  scenes: readonly (StoryboardScene & { video: number })[],
  goal: string,
  targetSec: number,
  language: SubtitleLanguage,
): string {
  const LEVEL: Record<TextLevel, string> = { clean: 'Sạch', easy: 'Dễ che', hard: 'Khó che' };
  const chars = Math.round(targetSec * SCRIPT_CHARS_PER_SEC[language]);
  const lines = Math.min(
    STORYBOARD.linesMax,
    Math.max(STORYBOARD.linesMin, Math.round(targetSec / 5)),
  );
  const list = scenes
    .map((s) => {
      const len = Math.round((s.end - s.start) * 10) / 10;
      const level = s.level ? `, ${LEVEL[s.level]}` : '';
      return `Cảnh ${s.ref + 1} (video ${s.video + 1}, ${len} giây${level}): ${s.note}`;
    })
    .join('\n');
  return [
    `Ngôn ngữ lời đọc: ${language}.`,
    goal
      ? `Mục tiêu của video: ${goal}`
      : 'Mục tiêu của video: giới thiệu sản phẩm cho người xem mạng xã hội.',
    `Video dài khoảng ${targetSec} giây: khoảng ${lines} câu, tổng cộng khoảng ${chars} ký tự, mỗi câu không quá ${STORYBOARD.lineMax} ký tự. Dùng tối đa ${STORYBOARD.picksMax} cảnh.`,
    `Các video: ${videos.map((v, i) => `video ${i + 1} “${v.title.slice(0, 120)}”`).join('; ')}.`,
    `Các cảnh có sẵn (${scenes.length} cảnh):`,
    list,
  ].join('\n');
}

/**
 * The lines of the AI's answer, each with the scenes it shows (numbers from 1 in the answer, from
 * 0 here): unknown and repeated scenes are left out, a line without a scene is dropped, and the
 * scenes past the most allowed are cut from the end (each line keeps one).
 */
export function parseStoryboard(answer: string, sceneCount: number): StoryboardLine[] {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const lines = (raw as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) throw new Error('AI không trả về danh sách câu');
  const used = new Set<number>();
  const out: StoryboardLine[] = [];
  for (const l of lines) {
    if (out.length >= Math.min(STORYBOARD.linesMax, STORYBOARD.picksMax)) break;
    const o = (l ?? {}) as { text?: unknown; scenes?: unknown };
    const text = fitLine(typeof o.text === 'string' ? o.text : '', STORYBOARD.lineMax);
    if (!text) continue;
    const scenes: number[] = [];
    for (const n of Array.isArray(o.scenes) ? o.scenes : []) {
      const ref = typeof n === 'number' && Number.isInteger(n) ? n - 1 : -1;
      if (ref < 0 || ref >= sceneCount || used.has(ref)) continue;
      if (scenes.length >= STORYBOARD.scenesPerLine) break;
      used.add(ref);
      scenes.push(ref);
    }
    if (scenes.length) out.push({ text, scenes });
  }
  if (out.length === 0) throw new Error('AI không viết được câu nào kèm cảnh hợp lệ');
  // Too many scenes in all: the later lines give theirs up first, keeping one each.
  let extra = out.reduce((n, l) => n + l.scenes.length, 0) - STORYBOARD.picksMax;
  for (let i = out.length - 1; i >= 0 && extra > 0; i--) {
    const l = out[i]!;
    const cut = Math.min(extra, l.scenes.length - 1);
    l.scenes = l.scenes.slice(0, l.scenes.length - cut);
    extra -= cut;
  }
  return out;
}

const storyboardSec = z
  .number()
  .min(0)
  .max(ASSEMBLE_LIMITS.totalMaxSec * 10);
/** The checked script read aloud, each line over its scenes (Sprint 110). */
export const storyboardVoiceSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            text: z.string().trim().min(1, 'Câu không được để trống').max(STORYBOARD.lineMax),
            scenes: z
              .array(
                z
                  .object({ assetId: z.uuid(), startSec: storyboardSec, endSec: storyboardSec })
                  .strict()
                  .refine((s) => s.endSec > s.startSec, {
                    message: 'Cảnh phải kết thúc sau khi bắt đầu',
                  }),
              )
              .min(1, 'Mỗi câu cần ít nhất một cảnh')
              .max(STORYBOARD.scenesPerLine),
          })
          .strict(),
      )
      .min(1)
      .max(STORYBOARD.linesMax),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
    voice: z.union([z.literal(VOICE_AUTO), z.enum(VOICES)]).default(VOICE_AUTO),
    style: z.string().trim().max(300).nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
  })
  .strict()
  .superRefine(styleChecked)
  .refine((v) => v.lines.reduce((n, l) => n + l.scenes.length, 0) <= STORYBOARD.picksMax, {
    message: `Tối đa ${STORYBOARD.picksMax} cảnh cho cả video`,
    path: ['lines'],
  })
  .refine((v) => !v.voice.startsWith('azure-') || v.language === 'vi', {
    message: 'Giọng của Azure chỉ đọc tiếng Việt: hãy chọn giọng khác cho ngôn ngữ này',
    path: ['voice'],
  });
export type StoryboardVoiceInput = z.input<typeof storyboardVoiceSchema>;

/** One part of the assembly a script makes: a cut of a scene and the line printed over it. */
export interface StoryboardClip {
  assetId: string;
  startSec: number;
  endSec: number;
  /** The line (from 0) read over it. */
  line: number;
  caption: string;
}

/**
 * The parts of the assembly (Sprint 110): each line's scenes cut to the time the line takes to
 * read, a little picture before and after. Scenes long enough share the time by their length; a
 * line longer than its scenes runs on into what follows the last scene in its video (to the
 * video's end when known). When each line is read, from the start of the assembly.
 */
export function storyboardCuts(
  lines: readonly {
    text: string;
    scenes: readonly { assetId: string; startSec: number; endSec: number }[];
  }[],
  /** Seconds each line takes to read. */
  speech: readonly number[],
  /** How long each video is, by id; null or missing when unknown. */
  durations: Readonly<Record<string, number | null | undefined>>,
): { clips: StoryboardClip[]; times: { start: number; end: number }[]; totalSec: number } {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const min = ASSEMBLE_LIMITS.clipMinSec;
  const clips: StoryboardClip[] = [];
  const times: { start: number; end: number }[] = [];
  let at = 0;
  lines.forEach((line, i) => {
    const said = speech[i] ?? 0;
    const need =
      STORYBOARD.leadSec + said + (i === lines.length - 1 ? STORYBOARD.endSec : STORYBOARD.tailSec);
    let scenes = line.scenes.filter((s) => s.endSec - s.startSec > 0);
    if (scenes.length === 0) scenes = line.scenes.slice(0, 1);
    const length = (s: { startSec: number; endSec: number }) => s.endSec - s.startSec;
    let cuts: { assetId: string; startSec: number; endSec: number }[];
    for (;;) {
      const total = scenes.reduce((n, s) => n + length(s), 0);
      if (total >= need) {
        cuts = scenes.map((s) => ({
          assetId: s.assetId,
          startSec: s.startSec,
          endSec: s.startSec + (need * length(s)) / total,
        }));
        // A slice too short to show: the shortest scene gives its time to the others.
        if (scenes.length > 1 && cuts.some((c) => c.endSec - c.startSec < min)) {
          const shortest = scenes.reduce((a, b) => (length(b) < length(a) ? b : a));
          scenes = scenes.filter((s) => s !== shortest);
          continue;
        }
      } else {
        cuts = scenes.map((s) => ({ ...s }));
        const last = cuts[cuts.length - 1]!;
        const own = durations[last.assetId];
        if (own != null)
          last.endSec = Math.max(last.endSec, Math.min(own, last.endSec + need - total));
      }
      break;
    }
    const start = at;
    for (const c of cuts) {
      const endSec = Math.max(c.endSec, c.startSec + min);
      clips.push({
        assetId: c.assetId,
        startSec: r2(c.startSec),
        endSec: r2(endSec),
        line: i,
        caption: line.text,
      });
      at += r2(endSec) - r2(c.startSec);
    }
    times.push({
      start: r2(start + STORYBOARD.leadSec),
      end: r2(start + STORYBOARD.leadSec + said),
    });
  });
  return { clips, times, totalSec: r2(at) };
}

export interface StoryboardVoiceResponse extends DubResponse {
  /** The parts of the assembly, in order, each with its line to print. */
  clips: StoryboardClip[];
  /** When each line is read in the assembly. */
  times: { start: number; end: number }[];
  totalSec: number;
}

// ------------------------------------------------- AI dựng video one step at a time (Sprint 112)

/**
 * The owner's order (Sprint 112): the script is written first, from the goal and what the videos
 * are about; it is read aloud; the videos are then split into scenes and searched for old text
 * and logos; and only then are the scenes picked, each line's scenes cut to the time it took to
 * read. Writing the script takes the same body as `storyboardSchema`.
 */
export interface StoryboardScriptResponse {
  lines: string[];
  /** Videos left out, and why. */
  skipped: { assetId: string; title: string; reason: string }[];
  /**
   * What the AI had of each video it wrote from (Sprint 115): the summary of its scenes, what is
   * said in it (its speech turned into text), and the text printed on it.
   */
  looked: { assetId: string; described: boolean; heard: boolean; read: boolean }[];
  language: SubtitleLanguage;
  model: string;
}

export const STORYBOARD_SCRIPT_RULES =
  'Bạn là biên tập viên video bán hàng ngắn trên mạng xã hội. Bạn nhận mục tiêu, tên các video của cùng một sản phẩm và (nếu có) tóm tắt nội dung từng video. Hãy viết kịch bản lời đọc: văn nói tự nhiên như người dẫn bán hàng đang kể, các câu ngắn gọn, dễ đọc thành tiếng, nối với nhau bằng từ nối để nghe liền một mạch (không liệt kê rời rạc): câu đầu gây chú ý ngay, các câu giữa nêu điểm mạnh có thể thấy trong video, câu cuối kêu gọi mua hoặc xem thêm. Mỗi câu sẽ được ghép với những cảnh cho thấy đúng điều nó nói, nên mỗi câu chỉ nói về một điều nhìn thấy được. Không dùng biểu tượng cảm xúc, dấu #, ký hiệu hay chữ viết tắt khó đọc; số viết sao cho đọc lên rõ ràng. Viết đúng ngôn ngữ được yêu cầu, dịch ý từ tên video nếu tên viết bằng tiếng khác. Chỉ dựa trên tên video, tóm tắt, lời nói trong video, chữ in trên video và mục tiêu: lời nói và chữ trên video thường là tiếng khác, hãy hiểu rồi dịch ý, lấy từ đó thông số và điểm mạnh của sản phẩm; máy nghe và máy đọc có thể sai vài chữ, chỗ nào vô nghĩa thì bỏ qua. Không nêu giá tiền hay khuyến mãi của video gốc (tiền tệ và chương trình ở nơi khác); không bịa giá, khuyến mãi, thông số, tên thương hiệu hay công dụng không có ở đó. Trả lời bằng đúng một đối tượng JSON dạng {"lines": ["câu 1", "câu 2"]}, không thêm chữ nào khác.';

/** Longest speech and printed text of one video given to the AI that writes a script (Sprint 115). */
export const STORYBOARD_HEARD_MAX = 600;
export const STORYBOARD_READ_MAX = 300;

/**
 * The request for a script: the goal, the length, and each video with what is known of it: the
 * summary of its scenes, what is said in it and what is printed on it (Sprint 115).
 */
export function storyboardScriptPrompt(
  videos: readonly {
    title: string;
    summary: string | null;
    heard?: { language: string | null; text: string } | null;
    read?: string[];
  }[],
  goal: string,
  targetSec: number,
  language: SubtitleLanguage,
): string {
  const chars = Math.round(targetSec * SCRIPT_CHARS_PER_SEC[language]);
  const lines = Math.min(
    STORYBOARD.linesMax,
    Math.max(STORYBOARD.linesMin, Math.round(targetSec / 5)),
  );
  return [
    `Ngôn ngữ lời đọc: ${language}.`,
    goal
      ? `Mục tiêu của video: ${goal}`
      : 'Mục tiêu của video: giới thiệu sản phẩm cho người xem mạng xã hội.',
    `Video dài khoảng ${targetSec} giây: khoảng ${lines} câu, tổng cộng khoảng ${chars} ký tự, mỗi câu không quá ${STORYBOARD.lineMax} ký tự.`,
    'Các video:',
    ...videos.flatMap((v, i) => [
      `Video ${i + 1} “${v.title.slice(0, 200)}”${v.summary ? `: ${v.summary.slice(0, 400)}` : ''}`,
      ...(v.heard?.text
        ? [
            `  Lời nói trong video ${i + 1}${v.heard.language ? ` (tiếng ${v.heard.language})` : ''}: ${v.heard.text.slice(0, STORYBOARD_HEARD_MAX)}`,
          ]
        : []),
      ...(v.read?.length
        ? [`  Chữ in trên video ${i + 1}: ${v.read.join(' / ').slice(0, STORYBOARD_READ_MAX)}`]
        : []),
    ]),
  ].join('\n');
}

/** The lines of the AI's answer, trimmed to the longest allowed; empty ones are left out. */
export function parseStoryboardScript(answer: string): string[] {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const lines = (raw as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) throw new Error('AI không trả về danh sách câu');
  const out = lines
    .map((l) =>
      fitLine(
        typeof l === 'string'
          ? l
          : typeof (l as { text?: unknown })?.text === 'string'
            ? (l as { text: string }).text
            : '',
        STORYBOARD.lineMax,
      ),
    )
    .filter(Boolean)
    .slice(0, STORYBOARD.linesMax);
  if (out.length === 0) throw new Error('AI không viết được câu nào');
  return out;
}

/** The script read aloud before any scene is picked (Sprint 112). */
export const storyboardReadSchema = z
  .object({
    lines: z
      .array(z.string().trim().min(1, 'Câu không được để trống').max(STORYBOARD.lineMax))
      .min(1, 'Cần ít nhất một câu')
      .max(STORYBOARD.linesMax),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
    voice: z.union([z.literal(VOICE_AUTO), z.enum(VOICES)]).default(VOICE_AUTO),
    style: z.string().trim().max(300).nullable().default(null),
    title: z.string().trim().min(1).max(200).nullable().default(null),
  })
  .strict()
  .superRefine(styleChecked)
  .refine((v) => !v.voice.startsWith('azure-') || v.language === 'vi', {
    message: 'Giọng của Azure chỉ đọc tiếng Việt: hãy chọn giọng khác cho ngôn ngữ này',
    path: ['voice'],
  });
export type StoryboardReadInput = z.input<typeof storyboardReadSchema>;

/**
 * The stretch of the video each line owns once it is read (Sprint 112): a little picture before
 * it, the time it is said, a little after (more after the last). The lines follow one another, so
 * the voice is placed before any scene is picked; the scenes of a line are then cut to fill its
 * stretch exactly (`storyboardCuts` cuts to the same length).
 */
export function storyboardSlots(speech: readonly number[]): {
  slots: { start: number; end: number }[];
  times: { start: number; end: number }[];
  totalSec: number;
} {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const slots: { start: number; end: number }[] = [];
  const times: { start: number; end: number }[] = [];
  let at = 0;
  speech.forEach((said, i) => {
    const need =
      STORYBOARD.leadSec +
      said +
      (i === speech.length - 1 ? STORYBOARD.endSec : STORYBOARD.tailSec);
    slots.push({ start: r2(at), end: r2(at + need) });
    times.push({ start: r2(at + STORYBOARD.leadSec), end: r2(at + STORYBOARD.leadSec + said) });
    at += need;
  });
  return { slots, times, totalSec: r2(at) };
}

export interface StoryboardReadResponse extends DubResponse {
  /** Seconds each line takes to say, in order. */
  seconds: number[];
  /** The stretch of the video each line owns. */
  slots: { start: number; end: number }[];
  /** When each line is said. */
  times: { start: number; end: number }[];
  totalSec: number;
}

/** Scenes picked for a script already read (Sprint 112): each line with the seconds it owns. */
export const storyboardScenesSchema = z
  .object({
    assetIds: z
      .array(z.uuid())
      .min(1, 'Chọn ít nhất một video')
      .max(STORYBOARD.videosMax, `Tối đa ${STORYBOARD.videosMax} video`),
    lines: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(STORYBOARD.lineMax),
            seconds: z.number().positive().max(60),
          })
          .strict(),
      )
      .min(1)
      .max(STORYBOARD.linesMax),
    language: z.enum(SUBTITLE_LANGUAGES).default('vi'),
  })
  .strict();
export type StoryboardScenesInput = z.input<typeof storyboardScenesSchema>;

export interface StoryboardScenesResponse {
  /** The lines as sent, each with the scenes picked for it (their `ref`); some may have none. */
  lines: StoryboardLine[];
  scenes: StoryboardScene[];
  skipped: { assetId: string; title: string; reason: string }[];
  /** How long each video is, by id: a short line of scenes runs on into its video. */
  durations: Record<string, number | null>;
  model: string;
}

export const STORYBOARD_SCENES_RULES =
  'Bạn là biên tập viên video bán hàng ngắn. Lời đọc đã được viết và đọc xong; bạn nhận từng câu với số giây nó chiếm trong video, và danh sách các cảnh có sẵn (lấy từ nhiều video của cùng một sản phẩm), mỗi cảnh có số, độ dài, mức chữ cũ và mô tả. Với mỗi câu, chọn 1 đến 3 cảnh cho thấy đúng điều câu đó nói, theo thứ tự hiện, tổng độ dài các cảnh nên bằng hoặc dài hơn số giây của câu. Ưu tiên cảnh "Sạch" (không có chữ cũ) rồi "Dễ che", chỉ dùng cảnh "Khó che" khi không còn cảnh nào hợp; không dùng một cảnh hai lần; tổng số cảnh không quá số được phép. Không sửa lời. Trả lời bằng đúng một đối tượng JSON dạng {"lines": [{"line": số câu, "scenes": [số cảnh, ...]}]}, không thêm chữ nào khác.';

/** The request for scenes: each line with its seconds, and every scene with its number. */
export function storyboardScenesPrompt(
  videos: readonly { title: string }[],
  scenes: readonly (StoryboardScene & { video: number })[],
  lines: readonly { text: string; seconds: number }[],
): string {
  const LEVEL: Record<TextLevel, string> = { clean: 'Sạch', easy: 'Dễ che', hard: 'Khó che' };
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return [
    `Dùng tối đa ${STORYBOARD.picksMax} cảnh cho cả video.`,
    `Các câu (${lines.length} câu):`,
    ...lines.map((l, i) => `Câu ${i + 1} (${r1(l.seconds)} giây): ${l.text}`),
    `Các video: ${videos.map((v, i) => `video ${i + 1} “${v.title.slice(0, 120)}”`).join('; ')}.`,
    `Các cảnh có sẵn (${scenes.length} cảnh):`,
    ...scenes.map((s) => {
      const level = s.level ? `, ${LEVEL[s.level]}` : '';
      return `Cảnh ${s.ref + 1} (video ${s.video + 1}, ${r1(s.end - s.start)} giây${level}): ${s.note}`;
    }),
  ].join('\n');
}

/**
 * The scenes of each line from the AI's answer (numbers from 1 in the answer, from 0 here): a line
 * the AI left out gets none, unknown and repeated scenes are left out, and the scenes past the
 * most allowed are cut from the later lines (each line keeps one).
 */
export function parseStoryboardScenes(
  answer: string,
  lineCount: number,
  sceneCount: number,
): number[][] {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to <= from) throw new Error('AI không trả lời bằng JSON');
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(from, to + 1));
  } catch {
    throw new Error('AI trả lời JSON không đọc được');
  }
  const lines = (raw as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) throw new Error('AI không trả về danh sách câu');
  const out: number[][] = Array.from({ length: lineCount }, () => []);
  const used = new Set<number>();
  lines.forEach((l, k) => {
    const o = (l ?? {}) as { line?: unknown; scenes?: unknown };
    const at = typeof o.line === 'number' && Number.isInteger(o.line) ? o.line - 1 : k;
    if (at < 0 || at >= lineCount || out[at]!.length) return;
    for (const n of Array.isArray(o.scenes) ? o.scenes : []) {
      const ref = typeof n === 'number' && Number.isInteger(n) ? n - 1 : -1;
      if (ref < 0 || ref >= sceneCount || used.has(ref)) continue;
      if (out[at]!.length >= STORYBOARD.scenesPerLine) break;
      used.add(ref);
      out[at]!.push(ref);
    }
  });
  if (out.every((s) => s.length === 0)) throw new Error('AI không chọn được cảnh hợp lệ nào');
  let extra = out.reduce((n, s) => n + s.length, 0) - STORYBOARD.picksMax;
  for (let i = out.length - 1; i >= 0 && extra > 0; i--) {
    const cut = Math.min(extra, Math.max(0, out[i]!.length - 1));
    out[i] = out[i]!.slice(0, out[i]!.length - cut);
    extra -= cut;
  }
  return out;
}

/**
 * Seconds of picture each line still lacks once its scenes are cut (Sprint 112): the voice is
 * already placed, so a line whose scenes (run on to the end of their video) are shorter than its
 * stretch would push the pictures of every later line out of step. Zero where it is filled.
 */
export function storyboardShort(
  clips: readonly StoryboardClip[],
  slots: readonly { start: number; end: number }[],
): number[] {
  return slots.map((s, i) => {
    const got = clips.filter((c) => c.line === i).reduce((n, c) => n + c.endSec - c.startSec, 0);
    const lack = s.end - s.start - got;
    return lack > 0.05 ? Math.round(lack * 10) / 10 : 0;
  });
}
