import { z } from 'zod';
import type postgres from 'postgres';
import { AGENT_TEMPLATES, CONNECTOR_TEMPLATES, SKILL_TEMPLATES, WORKFLOW_TEMPLATES } from '@maris/contracts';
import type { Route } from './routes';

/**
 * Handover documents (spec Part 42) that are generated from the running code, so they cannot drift:
 * the API reference from the router's own metadata and the Zod schemas that check each body, the
 * database schema from the migrated database, and the starter templates from the contracts.
 * sprint50.e2e-spec.ts fails when a file is out of date; UPDATE_DOCS=1 rewrites them.
 */

const GENERATED = '<!-- Tệp sinh tự động bởi apps/api/test/sprint50.e2e-spec.ts. Không sửa tay: chạy UPDATE_DOCS=1 để cập nhật. -->';
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Top-level fields of a body schema: name, type, required. */
function bodyFields(schema: unknown): string {
  if (!schema) return '';
  let js: any;
  try {
    js = z.toJSONSchema(schema as z.ZodType, { io: 'input', unrepresentable: 'any' });
  } catch {
    return '(xem schema trong packages/contracts)';
  }
  const props = (js.properties ?? js.allOf?.[0]?.properties) as Record<string, any> | undefined;
  if (!props) return js.type === 'array' ? 'mảng' : '';
  const required = new Set<string>(js.required ?? []);
  const type = (p: any): string => {
    if (p.enum) return p.enum.map(String).join('/');
    if (p.const !== undefined) return JSON.stringify(p.const);
    if (p.anyOf) return p.anyOf.map(type).join(' hoặc ');
    if (p.type === 'array') return `${type(p.items ?? {})}[]`;
    if (Array.isArray(p.type)) return p.type.join(' hoặc ');
    if (p.format === 'uuid') return 'uuid';
    return p.type ?? 'any';
  };
  return Object.entries(props)
    .map(([k, p]) => `\`${k}${required.has(k) ? '' : '?'}\`: ${type(p)}`)
    .join(', ');
}

const AREA_LABEL: Record<string, string> = {
  about: 'Thông tin bản cài',
  ads: 'Quảng cáo Meta',
  'ads-multi': 'Quảng cáo đa nền tảng',
  agent: 'Thiết bị và Worker (xác thực bằng khóa thiết bị)',
  ai: 'AI Gateway, Chat, Agent, Skill, Giao việc, Bộ nhớ',
  'audit-logs': 'Nhật ký kiểm toán',
  auth: 'Đăng nhập, MFA, doanh nghiệp',
  commerce: 'Shopify, POSCake',
  connectors: 'Connector Hub',
  content: 'Kho nội dung, sản xuất nội dung',
  crm: 'CRM',
  dashboard: 'Bảng điều khiển',
  demo: 'Bản DEMO và nghiệm thu',
  dev: 'AI Development Studio',
  devices: 'Thiết bị',
  finance: 'Tài chính',
  google: 'Google, YouTube',
  health: 'Tình trạng',
  hooks: 'Webhook nhận vào',
  inbox: 'Hộp thư khách hàng',
  invitations: 'Lời mời',
  license: 'Bản quyền',
  meta: 'Meta (Facebook, Instagram)',
  plugins: 'Plugin',
  roles: 'Vai trò',
  secrets: 'Secret Vault',
  system: 'Giám sát hệ thống',
  tenants: 'Doanh nghiệp (tenant)',
  tiktok: 'TikTok',
  updates: 'Cập nhật phần mềm',
  web: 'Website và SEO',
  workflows: 'Workflow',
  'worker-jobs': 'Việc của Worker',
};

export function apiMarkdown(rs: Route[]): string {
  const areas = new Map<string, Route[]>();
  for (const r of rs) {
    const a = r.path.split('/')[0] || '/';
    areas.set(a, [...(areas.get(a) ?? []), r]);
  }
  const out = [
    GENERATED,
    '',
    '# Tài liệu API',
    '',
    'Mọi đường dẫn bắt đầu bằng `/api/v1`. Đăng nhập bằng `POST /auth/login` để lấy token, gửi `Authorization: Bearer <token>` và',
    '`X-Tenant-Id: <id doanh nghiệp>` ở mỗi yêu cầu. Route của thiết bị (`agent/...`) dùng header `X-Maris-Device` thay cho token.',
    'Lỗi luôn có dạng `{ "error": { "code", "message", "details"? } }`; body sai trả 400 `VALIDATION_FAILED`.',
    '',
    `Có ${rs.length} route. Cột **Quyền**: quyền cần có trong doanh nghiệp; \`PUBLIC\` là không cần đăng nhập, \`đăng nhập\` là chỉ cần phiên đăng nhập.`,
    'Cột **Body**: các trường của nội dung JSON (dấu `?` là không bắt buộc); kiểu chi tiết và giới hạn nằm trong schema Zod ở `packages/contracts/src`.',
    '',
  ];
  for (const [area, list] of [...areas].sort(([a], [b]) => a.localeCompare(b))) {
    out.push(`## ${area}${AREA_LABEL[area] ? ` – ${AREA_LABEL[area]}` : ''}`, '', '| Phương thức | Đường dẫn | Quyền | Body |', '| --- | --- | --- | --- |');
    for (const r of list) {
      const auth =
        r.permission ??
        (r.guards.includes('AuthGuard') ? 'đăng nhập' : r.path.startsWith('agent/') ? 'thiết bị (`X-Maris-Device`)' : r.path.startsWith('hooks/') ? 'mã webhook' : 'PUBLIC');
      const body = r.body === 'raw' ? 'nội dung gốc (kiểm chữ ký)' : cell(bodyFields(r.bodySchema));
      out.push(`| ${r.method} | \`/${r.path}\` | ${auth} | ${body} |`);
    }
    out.push('');
  }
  return out.join('\n');
}

export async function databaseMarkdown(sql: postgres.Sql): Promise<string> {
  const tables = await sql`
    SELECT n.nspname AS schema, c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
           obj_description(c.oid) AS comment
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'public') AND n.nspname NOT LIKE 'pg_%'
    ORDER BY 1, 2`;
  const cols = await sql`
    SELECT table_schema AS schema, table_name AS name, column_name AS col, data_type AS type, is_nullable = 'YES' AS nullable
    FROM information_schema.columns
    WHERE table_schema NOT IN ('pg_catalog', 'information_schema', 'public')
    ORDER BY table_schema, table_name, ordinal_position`;
  const [{ n: migrations }] = (await sql`SELECT count(*)::int AS n FROM public.schema_migrations`.catch(() => [{ n: 0 }])) as { n: number }[];
  const byTable = new Map<string, string[]>();
  for (const c of cols) byTable.set(`${c.schema}.${c.name}`, [...(byTable.get(`${c.schema}.${c.name}`) ?? []), `${c.col} ${c.type}${c.nullable ? '' : ' NOT NULL'}`]);
  const out = [
    GENERATED,
    '',
    '# Database Schema',
    '',
    'Nguồn chuẩn là các file migration trong `packages/db/migrations` (không sửa file đã chạy, thay đổi bằng file mới); kiểu Drizzle ở',
    '`packages/db/src/schema.ts`. Bảng có `tenant_id` dùng Row-Level Security theo `maris_ctx.tenant_id()`; API chạy bằng role `maris_app`',
    'không vượt được RLS.',
    '',
    `Có ${tables.length} bảng trong ${new Set(tables.map((t) => t.schema)).size} schema${migrations ? `, sau ${migrations} migration` : ''}.`,
    '',
  ];
  let schema = '';
  for (const t of tables) {
    if (t.schema !== schema) {
      schema = t.schema;
      out.push(`## ${schema}`, '', '| Bảng | RLS | Cột |', '| --- | --- | --- |');
    }
    const rls = t.rls ? (t.forced ? 'bật, ép buộc' : 'bật') : 'không';
    out.push(`| \`${t.name}\` | ${rls} | ${cell((byTable.get(`${t.schema}.${t.name}`) ?? []).join(', '))} |`);
    const next = tables[tables.indexOf(t) + 1];
    if (!next || next.schema !== schema) out.push('');
  }
  return out.join('\n');
}

export function templatesMarkdown(): string {
  const out = [
    GENERATED,
    '',
    '# Mẫu có sẵn: Agent, Skill, Workflow, Connector',
    '',
    'Mỗi doanh nghiệp cài mẫu từ màn hình tương ứng (hoặc `pnpm demo:seed` cho bản DEMO). Nội dung đầy đủ của mẫu ở `packages/contracts/src`.',
    '',
    `## AI Agent (${AGENT_TEMPLATES.length}, \`agents.ts\`)`,
    '',
    '| Mã | Tên | Vai trò |',
    '| --- | --- | --- |',
    ...AGENT_TEMPLATES.map((t) => `| \`${t.key}\` | ${cell(t.name)} | ${cell(t.role)} |`),
    '',
    `## Skill (${SKILL_TEMPLATES.length}, \`skills.ts\`)`,
    '',
    '| Mã | Tên | Mô tả | Ô nhập | Mức quyền |',
    '| --- | --- | --- | --- | --- |',
    ...SKILL_TEMPLATES.map((t) => `| \`${t.key}\` | ${cell(t.name)} | ${cell(t.description)} | ${t.inputs.map((i) => i.label).join(', ')} | ${t.requiredLevel} |`),
    '',
    `## Workflow (${WORKFLOW_TEMPLATES.length}, \`workflows.ts\`)`,
    '',
    '| Mã | Tên | Mô tả | Skill dùng | Số bước |',
    '| --- | --- | --- | --- | --- |',
    ...WORKFLOW_TEMPLATES.map((t) => `| \`${t.key}\` | ${cell(t.name)} | ${cell(t.description)} | ${t.skills.join(', ')} | ${(t.graph as { nodes: unknown[] }).nodes.length} |`),
    '',
    `## Connector (${CONNECTOR_TEMPLATES.length}, \`connectors.ts\`)`,
    '',
    'Connector cài từ mẫu luôn ở trạng thái **Chưa kích hoạt** cho tới khi người có quyền `ai.approve` kiểm tra và bấm Kích hoạt.',
    '',
    '| Mã | Tên | Loại | Thao tác | Cần làm trước khi kích hoạt |',
    '| --- | --- | --- | --- | --- |',
    ...CONNECTOR_TEMPLATES.map(
      (t) => `| \`${t.key}\` | ${cell(t.name)} | ${t.kind} | ${t.capabilities.map((c) => `${c.label} (${c.risk})`).join(', ') || '–'} | ${cell(t.setup)} |`,
    ),
    '',
  ];
  return out.join('\n');
}
