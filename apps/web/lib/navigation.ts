/** Nhóm điều hướng (mục 8 của báo cáo). Mục có href đã dùng được; mục khác sẽ mở theo giai đoạn. */
export interface NavItem {
  code: string;
  name: string;
  href?: string;
}

export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Điều hành', items: [{ code: 'M01', name: 'Tổng quan', href: '/' }, { code: 'DEMO-NT', name: 'Nghiệm thu DEMO', href: '/acceptance' }, { code: 'M02', name: 'AI Tổng điều hành', href: '/command' }, { code: 'M07', name: 'Giao việc', href: '/tasks' }] },
  { title: 'AI', items: [{ code: 'M03', name: 'Chat AI', href: '/chat' }, { code: 'M03-HD', name: 'Hội đồng AI', href: '/council' }, { code: 'M04', name: 'AI Provider', href: '/ai' }, { code: 'M05', name: 'AI Agent', href: '/agents' }, { code: 'M05-SK', name: 'Skill', href: '/skills' }, { code: 'M34', name: 'Trung tâm Plugin', href: '/plugins' }, { code: 'M06', name: 'Bộ nhớ và kiến thức', href: '/memory' }] },
  { title: 'Nội dung', items: [{ code: 'M09', name: 'Kho nội dung gốc', href: '/content' }, { code: 'M10', name: 'Kho thành phẩm', href: '/content/items' }, { code: 'M16', name: 'Lịch xuất bản', href: '/calendar' }, { code: 'M11', name: 'Video AI' }] },
  { title: 'Kênh', items: [{ code: 'M17', name: 'Meta', href: '/meta' }, { code: 'M18', name: 'Google', href: '/google' }, { code: 'M19', name: 'TikTok', href: '/tiktok' }, { code: 'M20', name: 'YouTube', href: '/youtube' }, { code: 'M21', name: 'Website và SEO', href: '/website' }] },
  { title: 'Bán hàng', items: [{ code: 'M24', name: 'Hộp thư khách hàng', href: '/inbox' }, { code: 'M25', name: 'CRM và bán hàng', href: '/crm' }, { code: 'M23', name: 'Trung tâm quảng cáo', href: '/ads' }, { code: 'M23-DN', name: 'Quảng cáo đa nền tảng', href: '/ads/all' }, { code: 'M22', name: 'Shopify', href: '/shopify' }, { code: 'M26', name: 'POSCake', href: '/poscake' }, { code: 'B2B-01', name: 'Đối tác B2B', href: '/b2b' }] },
  { title: 'Tài chính', items: [{ code: 'M27', name: 'Doanh thu', href: '/finance' }, { code: 'M27-LN', name: 'Chi phí và lợi nhuận', href: '/finance/profit' }, { code: 'M27-HS', name: 'Hiệu suất kinh doanh', href: '/finance/performance' }, { code: 'M27-BC', name: 'Báo cáo tài chính', href: '/finance/reports' }] },
  { title: 'Dữ liệu', items: [{ code: 'M08', name: 'Workflow (dây chuyền)', href: '/workflows' }, { code: 'M35', name: 'Connector', href: '/connectors' }] },
  { title: 'Phát triển', items: [{ code: 'M36', name: 'AI Development Studio', href: '/dev' }, { code: 'M36-EC', name: 'Error Center', href: '/dev/errors' }, { code: 'M36-AC', name: 'Approval Center', href: '/dev/approvals' }, { code: 'M36-RM', name: 'Release Manager', href: '/dev/releases' }] },
  { title: 'Hạ tầng', items: [{ code: 'M31', name: 'VPS, Worker, GPU', href: '/infra' }, { code: 'M32', name: 'Việc của Worker', href: '/infra/jobs' }, { code: 'M37', name: 'Giám sát hệ thống', href: '/system' }] },
  {
    title: 'Hệ thống',
    items: [
      { code: 'SYS-M', name: 'Thành viên', href: '/members' },
      { code: 'SYS-S', name: 'Secret Vault', href: '/secrets' },
      { code: 'M40', name: 'Nhật ký kiểm toán', href: '/audit' },
      { code: 'SYS-L', name: 'Bản quyền', href: '/license' },
      { code: 'SYS-LI', name: 'Cấp bản quyền', href: '/license/issue' },
      { code: 'SYS-U', name: 'Cập nhật phần mềm', href: '/updates' },
      { code: 'SYS-RS', name: 'Release Server', href: '/updates/publish' },
    ],
  },
];

