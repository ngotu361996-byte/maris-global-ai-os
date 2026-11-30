/**
 * Sample data for the DEMO (Phase 13, Sprint 49). Everything goes through the public HTTP API with
 * the owner's own session, so it passes the same validation, permissions and audit log as work
 * done by hand. Only data a person would type in is seeded: customers, notes, content drafts,
 * fixed costs, memories, a task waiting for approval and the built-in templates. Revenue, orders,
 * ads and channel figures are not invented; they appear once a store or account is connected.
 */

export interface SeedResponse {
  status: number;
  body: any;
}
/** One request to the API, already signed in and scoped to the DEMO tenant. */
export type SeedCall = (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => Promise<SeedResponse>;

export interface SeedReport {
  agents: number;
  skills: number;
  workflows: number;
  contacts: number;
  notes: number;
  folders: number;
  items: number;
  expenses: number;
  memories: number;
  tasks: number;
}

export const DEMO_TENANT_NAME = 'MARIS DEMO';

const CONTACTS: { name: string; phone?: string; email?: string; stage: string; tags: string[]; valueVnd: number | null; note: string; notes: string[] }[] = [
  { name: 'Nguyễn Thị Lan (mẫu)', phone: '0900000001', stage: 'new', tags: ['facebook', 'mỹ phẩm'], valueVnd: 1_500_000, note: 'Hỏi giá bộ dưỡng da qua Messenger.', notes: ['Đã gửi bảng giá, hẹn gọi lại thứ Hai.'] },
  { name: 'Trần Văn Minh (mẫu)', phone: '0900000002', stage: 'contacted', tags: ['tiktok'], valueVnd: 3_200_000, note: 'Xem video TikTok, muốn mua sỉ 10 hộp.', notes: ['Gọi lần 1: cần báo giá sỉ.', 'Đã gửi báo giá sỉ qua Zalo.'] },
  { name: 'Lê Hoàng Anh (mẫu)', email: 'hoanganh@example.com', stage: 'qualified', tags: ['website'], valueVnd: 8_000_000, note: 'Đại lý tại Đà Nẵng, cần hợp đồng.', notes: ['Đã gửi mẫu hợp đồng đại lý.'] },
  { name: 'Phạm Thu Hà (mẫu)', phone: '0900000004', stage: 'won', tags: ['khách cũ'], valueVnd: 2_400_000, note: 'Mua lần thứ ba.', notes: ['Đã giao hàng, khách hài lòng.'] },
  { name: 'Võ Quốc Bảo (mẫu)', phone: '0900000005', stage: 'lost', tags: ['facebook'], valueVnd: null, note: 'Chọn bên khác vì giá.', notes: [] },
  { name: 'Đặng Mai Phương (mẫu)', email: 'maiphuong@example.com', stage: 'new', tags: ['instagram'], valueVnd: 900_000, note: 'Hỏi về chương trình khuyến mãi.', notes: [] },
];

const MEMORIES = [
  { title: 'Giọng văn thương hiệu', content: 'Thân thiện, ngắn gọn, xưng "mình" và gọi khách là "bạn". Không hứa hẹn công dụng chữa bệnh.', pinned: true },
  { title: 'Sản phẩm chủ lực (mẫu)', content: 'Bộ dưỡng da thảo mộc 3 bước, giá niêm yết 450.000 đồng. Khách chính: nữ 22–35 tuổi ở thành phố lớn.' },
  { title: 'Chính sách đổi trả (mẫu)', content: 'Đổi trả trong 7 ngày nếu sản phẩm còn nguyên tem. Miễn phí giao hàng cho đơn từ 500.000 đồng.' },
];

const ITEMS = [
  { title: 'Bài Facebook: ra mắt bộ dưỡng da (mẫu)', platform: 'facebook', tags: ['ra mắt'], body: 'Bộ dưỡng da thảo mộc 3 bước đã có mặt! Nhẹ dịu, phù hợp da nhạy cảm. Bình luận "QUAN TÂM" để nhận ưu đãi tuần đầu.', more: 'Bộ dưỡng da thảo mộc 3 bước chính thức ra mắt. Chỉ 3 phút mỗi tối cho làn da khỏe hơn. Bình luận "QUAN TÂM" để nhận ưu đãi 10% tuần đầu.', submit: true },
  { title: 'Kịch bản TikTok 30 giây (mẫu)', platform: 'tiktok', tags: ['video ngắn'], body: 'Cảnh 1 (0–5s): cận tay mở hộp. Cảnh 2 (5–20s): 3 bước dưỡng da. Cảnh 3 (20–30s): kêu gọi bấm giỏ hàng.', more: null, submit: false },
  { title: 'Bài Instagram: mẹo chăm da mùa khô (mẫu)', platform: 'instagram', tags: ['mẹo'], body: '3 mẹo chăm da mùa khô: uống đủ nước, dưỡng ẩm ngay sau khi rửa mặt, và đừng quên kem chống nắng.', more: null, submit: false },
  { title: 'Email chăm sóc khách cũ (mẫu)', platform: null, tags: ['email'], body: 'Cảm ơn bạn đã tin dùng sản phẩm. Tặng bạn mã giảm 15% cho lần mua tiếp theo, hạn dùng 30 ngày.', more: null, submit: false },
];

const EXPENSES = [
  { category: 'rent', description: 'Thuê văn phòng (mẫu)', amount: 8_000_000 },
  { category: 'salary', description: 'Lương nhân viên (mẫu)', amount: 25_000_000 },
  { category: 'software', description: 'Phần mềm và tên miền (mẫu)', amount: 1_200_000 },
  { category: 'logistics', description: 'Phí giao hàng (mẫu)', amount: 3_500_000 },
];

function expect2xx(r: SeedResponse, what: string): any {
  if (r.status < 200 || r.status >= 300) {
    const msg = typeof r.body?.error?.message === 'string' ? r.body.error.message : `HTTP ${r.status}`;
    throw new Error(`${what}: ${msg}`);
  }
  return r.body;
}

/** The first and last day of the month that `today` falls in (YYYY-MM-DD). */
export function monthOf(today: string): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Seeds one DEMO tenant. Safe to run on a tenant that already has templates; sample rows are added once per run. */
export async function seedDemo(call: SeedCall, today: string, log: (line: string) => void = () => undefined): Promise<SeedReport> {
  const report: SeedReport = { agents: 0, skills: 0, workflows: 0, contacts: 0, notes: 0, folders: 0, items: 0, expenses: 0, memories: 0, tasks: 0 };

  log('Cài mẫu AI Agent, Skill và Workflow…');
  report.agents = (expect2xx(await call('POST', '/ai/agents/templates', { keys: [] }), 'Mẫu AI Agent') as unknown[]).length;
  report.skills = (expect2xx(await call('POST', '/ai/skills/templates'), 'Mẫu Skill') as unknown[]).length;
  report.workflows = (expect2xx(await call('POST', '/workflows/templates'), 'Mẫu Workflow') as { created: unknown[] }).created.length;

  log('Tạo dự án và bộ nhớ AI…');
  const project = expect2xx(
    await call('POST', '/ai/projects', { name: 'Thương hiệu DEMO', description: 'Kiến thức mẫu về thương hiệu, sản phẩm và chính sách để AI dùng khi trả lời.' }),
    'Dự án',
  );
  for (const m of MEMORIES) {
    expect2xx(await call('POST', `/ai/projects/${project.id}/memories`, m), 'Bộ nhớ');
    report.memories++;
  }

  log('Tạo khách hàng mẫu trong CRM…');
  for (const c of CONTACTS) {
    const { notes, ...body } = c;
    const contact = expect2xx(await call('POST', '/crm/contacts', body), 'Khách hàng');
    report.contacts++;
    for (const n of notes) {
      expect2xx(await call('POST', `/crm/contacts/${contact.id}/notes`, { body: n }), 'Ghi chú khách hàng');
      report.notes++;
    }
  }

  log('Tạo thư mục và nội dung mẫu…');
  expect2xx(await call('POST', '/content/folders', { library: 'source', name: 'Ảnh sản phẩm (mẫu)' }), 'Thư mục');
  const outFolder = expect2xx(await call('POST', '/content/folders', { library: 'output', name: 'Bài đăng tháng này (mẫu)' }), 'Thư mục');
  report.folders = 2;
  for (const it of ITEMS) {
    const item = expect2xx(
      await call('POST', '/content/items', { title: it.title, kind: 'text', platform: it.platform, folderId: outFolder.id, tags: it.tags, body: it.body }),
      'Nội dung',
    );
    report.items++;
    if (it.more) expect2xx(await call('POST', `/content/items/${item.id}/versions`, { body: it.more, note: 'Bản sửa thứ hai' }), 'Phiên bản');
    if (it.submit) expect2xx(await call('POST', `/content/items/${item.id}/submit`), 'Gửi duyệt');
  }

  log('Ghi chi phí cố định tháng này…');
  const { from, to } = monthOf(today);
  for (const e of EXPENSES) {
    expect2xx(await call('POST', '/finance/expenses', { ...e, currency: 'VND', from, to }), 'Chi phí');
    report.expenses++;
  }

  log('Tạo một việc chờ duyệt…');
  expect2xx(
    await call('POST', '/ai/tasks', {
      title: 'Lập kế hoạch nội dung tuần tới (mẫu)',
      goal: 'Đề xuất 5 bài đăng cho Facebook và TikTok tuần tới cho bộ dưỡng da thảo mộc.',
      scope: 'Chỉ soạn nháp trong Kho thành phẩm; không đăng, không chạy quảng cáo.',
      successCriteria: 'Có 5 bản nháp theo giọng văn thương hiệu, mỗi bài dưới 120 chữ.',
      budgetUsd: 0.5,
      projectId: project.id,
    }),
    'Việc',
  );
  report.tasks = 1;
  return report;
}
