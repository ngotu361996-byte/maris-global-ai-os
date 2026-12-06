import { z } from 'zod';

/**
 * Phase 13 (Sprint 49): the DEMO the system owner accepts. The Acceptance Center lists the 40
 * centers of spec Part 05; for each one it says where to try it, what to try, and whether what it
 * needs (an AI provider, a connected account, a worker) is ready in this tenant. A center whose
 * connection is missing is shown "chưa kích hoạt", never with made-up data. The owner records a
 * verdict (đạt, chưa đạt, bỏ qua) with a note for each center.
 */

/** What a center needs before it can be tried for real. */
export const DEMO_READINESS_KEYS = [
  'ai',
  'meta',
  'google',
  'youtube',
  'tiktok',
  'website',
  'shop',
  'ads',
  'worker',
  'code_runner',
  'repo',
] as const;
export type DemoReadinessKey = (typeof DEMO_READINESS_KEYS)[number];

export const DEMO_READINESS_LABEL: Record<DemoReadinessKey, { name: string; how: string; href: string }> = {
  ai: { name: 'AI Provider', how: 'Thêm một AI Provider (ví dụ OpenAI) và bật nó', href: '/ai' },
  meta: { name: 'Tài khoản Meta', how: 'Kết nối tài khoản Facebook trong Trung tâm Meta', href: '/meta' },
  google: { name: 'Tài khoản Google', how: 'Kết nối tài khoản Google trong Trung tâm Google', href: '/google' },
  youtube: { name: 'Kênh YouTube', how: 'Bật một kênh YouTube trong Trung tâm Google', href: '/google' },
  tiktok: { name: 'Tài khoản TikTok', how: 'Kết nối tài khoản TikTok', href: '/tiktok' },
  website: { name: 'Website', how: 'Thêm website trong Trung tâm Website và SEO', href: '/website' },
  shop: { name: 'Cửa hàng', how: 'Kết nối Shopify hoặc POSCake', href: '/shopify' },
  ads: { name: 'Tài khoản quảng cáo', how: 'Bật một tài khoản quảng cáo Meta', href: '/meta' },
  worker: { name: 'Máy Worker', how: 'Ghép nối một máy GPU, Media hoặc AI cục bộ', href: '/infra' },
  code_runner: { name: 'Máy Code Runner', how: 'Ghép nối một máy Code Runner có Docker', href: '/infra' },
  repo: { name: 'Kho mã', how: 'Thêm kho mã GitHub trong AI Development Studio', href: '/dev' },
};

export interface MarisCenter {
  code: string;
  name: string;
  /** The screen to open; the first one when there are several. */
  href: string;
  /** What to try, in one or two sentences. */
  tryIt: string;
  /** Without these the center cannot be tried for real ("chưa kích hoạt"). */
  needs: readonly DemoReadinessKey[];
}

/** The 40 centers of spec Part 05, in order. */
export const MARIS_CENTERS: readonly MarisCenter[] = [
  { code: 'M01', name: 'Tổng quan doanh nghiệp', href: '/', tryIt: 'Xem các ô số liệu tháng này; ô nào chưa có nguồn dữ liệu phải ghi rõ, không có số giả.', needs: [] },
  { code: 'M02', name: 'AI Tổng điều hành', href: '/command', tryIt: 'Ra một lệnh bằng lời, ví dụ “lập kế hoạch nội dung tuần này”, và xem kế hoạch AI chia việc.', needs: ['ai'] },
  { code: 'M03', name: 'Trung tâm Chat AI', href: '/chat', tryIt: 'Hỏi AI một câu, thử chế độ Hội đồng AI và xem chi phí mỗi câu trả lời.', needs: ['ai'] },
  { code: 'M04', name: 'Quản lý AI Provider', href: '/ai', tryIt: 'Xem nhà cung cấp, model, ngân sách và chi phí đã dùng.', needs: [] },
  { code: 'M05', name: 'Quản lý AI Agent', href: '/agents', tryIt: 'Tạo một Agent từ mẫu, xem quyền và giới hạn của nó.', needs: ['ai'] },
  { code: 'M06', name: 'Bộ nhớ và kiến thức AI', href: '/memory', tryIt: 'Thêm một ghi nhớ về doanh nghiệp, hỏi lại trong Chat AI để xem AI dùng nó.', needs: [] },
  { code: 'M07', name: 'Trung tâm giao việc', href: '/tasks', tryIt: 'Giao một việc cho AI, duyệt kế hoạch và theo dõi tiến độ ở thanh dưới.', needs: ['ai'] },
  { code: 'M08', name: 'Dây chuyền tự động hóa', href: '/workflows', tryIt: 'Mở workflow mẫu, chạy thử và xem nhật ký từng bước.', needs: [] },
  { code: 'M09', name: 'Kho nội dung gốc', href: '/content', tryIt: 'Tải lên một ảnh hoặc video, xem thư mục và quyền sử dụng của tệp.', needs: [] },
  { code: 'M10', name: 'Kho nội dung thành phẩm', href: '/content/items', tryIt: 'Mở một thành phẩm mẫu, xem các phiên bản và trạng thái duyệt.', needs: [] },
  { code: 'M11', name: 'Nhà máy sản xuất video AI', href: '/content', tryIt: 'Trong Kho nội dung gốc, bấm vào một video rồi bấm nút “Xử lý video” (cắt, đổi tỉ lệ, gắn logo, lồng giọng) và xem việc chạy trên máy Worker.', needs: ['worker'] },
  { code: 'M12', name: 'Nhà máy sản xuất hình ảnh AI', href: '/content/items', tryIt: 'Từ một ảnh gốc, tạo các cỡ ảnh cho từng kênh và gắn logo trên máy Worker.', needs: ['worker'] },
  { code: 'M13', name: 'Nhà máy sản xuất nội dung AI', href: '/content/items', tryIt: 'Cho AI viết phiên bản mới của một bài với giọng văn và ngân sách bạn chọn.', needs: ['ai'] },
  { code: 'M14', name: 'Trung tâm dịch thuật và giọng đọc', href: '/content/items', tryIt: 'Tạo giọng đọc cho một bài viết (giọng nữ hoặc nam) và nghe thử.', needs: ['ai'] },
  { code: 'M15', name: 'Duyệt và phân bổ nội dung', href: '/content/items', tryIt: 'Gửi duyệt, xem kết quả kiểm định chính sách, duyệt hoặc trả lại một thành phẩm.', needs: [] },
  { code: 'M16', name: 'Lịch xuất bản đa nền tảng', href: '/calendar', tryIt: 'Xem lịch tuần và tháng, kéo một bài sang ngày khác.', needs: [] },
  { code: 'M17', name: 'Trung tâm Facebook và Instagram', href: '/meta', tryIt: 'Xem Page và Instagram đã kết nối, đăng thử một bài đã duyệt.', needs: ['meta'] },
  { code: 'M18', name: 'Trung tâm Google Marketing', href: '/google', tryIt: 'Xem tài khoản Google, hạn mức hôm nay và lượt gọi gần đây.', needs: ['google'] },
  { code: 'M19', name: 'Trung tâm TikTok', href: '/tiktok', tryIt: 'Xem tài khoản TikTok và đăng thử một video đã duyệt.', needs: ['tiktok'] },
  { code: 'M20', name: 'Trung tâm YouTube', href: '/youtube', tryIt: 'Tải lên thử một video đã duyệt và theo dõi phần trăm đã tải.', needs: ['youtube'] },
  { code: 'M21', name: 'Trung tâm Website và SEO', href: '/website', tryIt: 'Xem số liệu Search Console và GA4 của website.', needs: ['website'] },
  { code: 'M22', name: 'Trung tâm thương mại điện tử', href: '/shopify', tryIt: 'Xem sản phẩm, tồn kho và đơn hàng đồng bộ từ cửa hàng.', needs: ['shop'] },
  { code: 'M23', name: 'Trung tâm quảng cáo', href: '/ads', tryIt: 'Xem chiến dịch, chi phí và đề xuất của AI; mọi thay đổi ngân sách phải chờ duyệt.', needs: ['ads'] },
  { code: 'M24', name: 'Chăm sóc khách hàng', href: '/inbox', tryIt: 'Đọc tin nhắn khách, xem câu trả lời AI gợi ý và gửi sau khi sửa.', needs: ['meta'] },
  { code: 'M25', name: 'CRM và bán hàng', href: '/crm', tryIt: 'Mở danh sách khách hàng mẫu, thêm ghi chú và đổi giai đoạn bán hàng.', needs: [] },
  { code: 'M26', name: 'Đơn hàng và kho hàng', href: '/poscake', tryIt: 'Xem đơn hàng và kho đồng bộ từ POSCake hoặc Shopify.', needs: ['shop'] },
  { code: 'M27', name: 'Doanh thu và lợi nhuận', href: '/finance', tryIt: 'Xem doanh thu, chi phí mẫu và lợi nhuận; doanh thu chỉ có khi cửa hàng đã kết nối.', needs: [] },
  { code: 'M28', name: 'Phân tích dữ liệu', href: '/finance/performance', tryIt: 'Xem hiệu suất theo kênh, sản phẩm và chiến dịch; xuất báo cáo.', needs: [] },
  { code: 'M29', name: 'Trung tâm hạn mức API', href: '/meta', tryIt: 'Xem hạn mức API của Meta và Google, các ngưỡng 75%, 85%, 90%.', needs: ['meta'] },
  { code: 'M30', name: 'Bảo vệ chính sách nền tảng', href: '/content/items', tryIt: 'Mở kết quả kiểm định của một thành phẩm (lỗi, cảnh báo, thông tin) trước khi đăng.', needs: [] },
  { code: 'M31', name: 'Điều khiển VPS và máy tính', href: '/infra', tryIt: 'Xem các máy đã ghép nối, trạng thái và tài nguyên.', needs: ['worker'] },
  { code: 'M32', name: 'Quản lý Worker và GPU', href: '/infra/jobs', tryIt: 'Giao một việc thử cho Worker, hủy hoặc chuyển sang máy khác.', needs: ['worker'] },
  { code: 'M33', name: 'Kho ứng dụng MARIS App Center', href: '/plugins', tryIt: 'Xem các ứng dụng và plugin có thể cài, cài thử một plugin.', needs: [] },
  { code: 'M34', name: 'Trung tâm Plugin và Skill', href: '/skills', tryIt: 'Xem Skill mẫu, bật một Skill cho Agent.', needs: [] },
  { code: 'M35', name: 'Trung tâm Connector và MCP', href: '/connectors', tryIt: 'Xem các connector; connector chưa kết nối phải ghi “chưa kích hoạt”.', needs: [] },
  { code: 'M36', name: 'AI Development Studio', href: '/dev', tryIt: 'Mở kho mã, giao AI sửa một lỗi nhỏ, chạy kiểm thử và xem ảnh DEMO trước khi duyệt.', needs: ['repo', 'code_runner'] },
  { code: 'M37', name: 'AI SRE và bảo trì hệ thống', href: '/system', tryIt: 'Xem tình trạng API, cơ sở dữ liệu, hàng đợi và cảnh báo.', needs: [] },
  { code: 'M38', name: 'Quản lý phiên bản và cập nhật', href: '/updates', tryIt: 'Kiểm tra bản cập nhật mới và xem lịch sử phiên bản.', needs: [] },
  { code: 'M39', name: 'Quản lý người dùng và bản quyền', href: '/members', tryIt: 'Mời một thành viên, đổi vai trò, xem bản quyền của bản cài.', needs: [] },
  { code: 'M40', name: 'Cấu hình, bảo mật và kiểm toán', href: '/audit', tryIt: 'Xem nhật ký kiểm toán, bấm kiểm tra chuỗi nhật ký; xem Secret Vault.', needs: [] },
];

export const MARIS_CENTER_CODES = MARIS_CENTERS.map((c) => c.code);

export const ACCEPTANCE_STATUSES = ['pass', 'fail', 'skip'] as const;
export type AcceptanceStatus = (typeof ACCEPTANCE_STATUSES)[number];
export const ACCEPTANCE_STATUS_LABEL: Record<AcceptanceStatus, string> = {
  pass: 'Đạt',
  fail: 'Chưa đạt',
  skip: 'Bỏ qua',
};

export const centerCodeSchema = z.string().regex(/^M(0[1-9]|[1-3][0-9]|40)$/, 'Mã trung tâm từ M01 đến M40');

export const recordAcceptanceSchema = z
  .object({
    status: z.enum(ACCEPTANCE_STATUSES),
    note: z.string().trim().max(2000).default(''),
  })
  .strict()
  // A center that is not accepted needs a reason, so the team knows what to fix.
  .refine((v) => v.status !== 'fail' || v.note.length > 0, { message: 'Ghi lý do khi chưa đạt', path: ['note'] });
export type RecordAcceptance = z.input<typeof recordAcceptanceSchema>;

export interface AcceptanceVerdict {
  status: AcceptanceStatus;
  note: string;
  decidedBy: string;
  decidedByName: string;
  decidedAt: string;
}

export interface AcceptanceCenter extends MarisCenter {
  /** The needs that are not ready yet; empty means it can be tried now. */
  missing: DemoReadinessKey[];
  verdict: AcceptanceVerdict | null;
}

export interface AcceptanceResponse {
  tenantName: string;
  isDemo: boolean;
  readiness: Record<DemoReadinessKey, boolean>;
  centers: AcceptanceCenter[];
  summary: { total: number; pass: number; fail: number; skip: number; open: number; notActivated: number };
}
