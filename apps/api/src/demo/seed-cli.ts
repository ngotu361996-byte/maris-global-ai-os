#!/usr/bin/env node
/**
 * pnpm demo:seed [-- --api http://localhost:4000/api/v1] [--again]
 *
 * Signs in with an existing account (MARIS_EMAIL and MARIS_PASSWORD, or asks), creates the
 * "MARIS DEMO" tenant marked DEMO with that person as Owner, and fills it with sample data through
 * the API. Run once; --again makes another DEMO tenant. Real tenants are never touched.
 */
import { createInterface } from 'node:readline';
import type { MeResponse, TenantResponse } from '@maris/contracts';
import { DEMO_TENANT_NAME, seedDemo, type SeedCall } from './seed';

const argv = process.argv.slice(2);
const arg = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const API = (arg('api') ?? process.env.MARIS_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');

function ask(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    out._writeToOutput = (s: string) => {
      if (s.startsWith(question)) process.stdout.write(question);
      else if (s.includes('\n') || s.includes('\r')) process.stdout.write('\n');
      else process.stdout.write('*');
    };
  }
  return new Promise((resolve) =>
    rl.question(question, (a) => {
      rl.close();
      resolve(a.trim());
    }),
  );
}

async function http(method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json as any };
}

async function main() {
  try {
    await fetch(`${API}/health`);
  } catch {
    throw new Error(`Không kết nối được MARIS API ở ${API}. Hãy chạy API trước (tab "Windows PowerShell 5.1").`);
  }
  const email = process.env.MARIS_EMAIL || (await ask('Email đăng nhập MARIS: '));
  const password = process.env.MARIS_PASSWORD || (await ask('Mật khẩu: ', true));
  let login = await http('POST', '/auth/login', { email, password });
  if (login.status === 401 && login.body?.error?.code === 'MFA_REQUIRED') {
    const totp = await ask('Mã xác thực 2 lớp (6 số): ');
    login = await http('POST', '/auth/login', { email, password, totp });
  }
  if (login.status !== 200 || !login.body?.token) throw new Error(`Đăng nhập không được: ${login.body?.error?.message ?? `HTTP ${login.status}`}`);
  const auth = { Authorization: `Bearer ${login.body.token as string}` };

  const me = (await http('GET', '/auth/me', undefined, auth)).body as MeResponse;
  const existing = me.memberships.find((m) => m.isDemo && m.tenantName === DEMO_TENANT_NAME);
  if (existing && !argv.includes('--again')) {
    console.log(`Đã có doanh nghiệp "${DEMO_TENANT_NAME}". Chọn nó ở ô doanh nghiệp góc trên trang web, rồi mở "Nghiệm thu DEMO".`);
    console.log('Muốn tạo thêm một bản DEMO mới, chạy lại với --again.');
    return;
  }
  const created = await http('POST', '/auth/tenants', { name: DEMO_TENANT_NAME, demo: true }, auth);
  if (created.status !== 201) throw new Error(`Không tạo được doanh nghiệp DEMO: ${created.body?.error?.message ?? `HTTP ${created.status}`}`);
  const tenant = created.body as TenantResponse;
  console.log(`Đã tạo doanh nghiệp "${tenant.name}" (DEMO).`);

  const call: SeedCall = (method, path, body) => http(method, path, body, { ...auth, 'X-Tenant-Id': tenant.id });
  const today = new Date().toISOString().slice(0, 10);
  const r = await seedDemo(call, today, (l) => console.log(`- ${l}`));
  console.log('');
  console.log('Xong. Dữ liệu mẫu đã nạp:');
  console.log(`  ${r.agents} AI Agent, ${r.skills} Skill, ${r.workflows} Workflow`);
  console.log(`  ${r.contacts} khách hàng, ${r.notes} ghi chú, ${r.items} nội dung, ${r.expenses} khoản chi phí`);
  console.log(`  ${r.memories} ghi nhớ AI, ${r.tasks} việc chờ duyệt`);
  console.log('Mở trang web, chọn "[DEMO] MARIS DEMO" ở ô doanh nghiệp góc trên, rồi mở "Nghiệm thu DEMO".');
}

main().catch((e: unknown) => {
  console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
