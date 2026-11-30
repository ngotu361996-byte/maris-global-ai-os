import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { MARIS_CENTERS, type AcceptanceResponse, type MeResponse } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';
import { DEMO_TENANT_NAME, monthOf, seedDemo, type SeedCall } from '../src/demo/seed';

const OWNER = { email: 'owner49@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Công ty thật' };
type Row = Record<string, any>;

/**
 * The DEMO for the owner's acceptance (Phase 13): a tenant marked DEMO, filled with sample data
 * through the API, and the Acceptance Center that lists the 40 centers of spec Part 05, says which
 * are not activated yet, and records the owner's verdict on each one.
 */
describe('Sprint 49 (e2e): DEMO install and acceptance', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token: string;
  let realTenant: string;
  let demoTenant: string;
  let memberToken: string;
  const as = (tenant: string, t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenant });

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    realTenant = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
  });
  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('creates a DEMO tenant: marked in the tenant, in /auth/me and in the audit log', async () => {
    const created = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: DEMO_TENANT_NAME, demo: true }).expect(201);
    expect(created.body).toMatchObject({ name: DEMO_TENANT_NAME, isDemo: true });
    demoTenant = created.body.id;
    const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(200)).body as MeResponse;
    expect(me.memberships.find((m) => m.tenantId === demoTenant)).toMatchObject({ isDemo: true, role: 'owner' });
    expect(me.memberships.find((m) => m.tenantId === realTenant)).toMatchObject({ isDemo: false });
    expect((await http.get('/api/v1/tenants/current').set(as(demoTenant)).expect(200)).body.isDemo).toBe(true);
    expect((await http.get('/api/v1/tenants/current').set(as(realTenant)).expect(200)).body.isDemo).toBe(false);
    // A tenant made without the flag is a real one.
    const plain = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: 'Không phải DEMO' }).expect(201);
    expect(plain.body.isDemo).toBe(false);
    const [audit] = await db`SELECT metadata FROM security.audit_logs WHERE tenant_id = ${demoTenant} AND action = 'tenant.created'`;
    expect(audit!.metadata).toMatchObject({ demo: true });
    await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: 'X', demo: 'yes' }).expect(400);
  });

  it('seeds sample data through the API into the DEMO tenant only, and no made-up revenue', async () => {
    const call: SeedCall = async (method, path, body) => {
      const r = await http[method.toLowerCase() as 'get' | 'post' | 'put'](`/api/v1${path}`).set(as(demoTenant)).send(body as object);
      return { status: r.status, body: r.body };
    };
    const lines: string[] = [];
    const report = await seedDemo(call, '2026-11-30', (l) => lines.push(l));
    expect(report).toMatchObject({ contacts: 6, notes: 5, folders: 2, items: 4, expenses: 4, memories: 3, tasks: 1 });
    expect(report.agents).toBeGreaterThanOrEqual(30);
    expect(report.skills).toBeGreaterThan(0);
    expect(report.workflows).toBeGreaterThan(0);
    expect(lines.length).toBeGreaterThan(3);

    const count = async (table: string, tenant: string) =>
      Number((await db.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenant]))[0]!.n);
    expect(await count('crm.contacts', demoTenant)).toBe(6);
    expect(await count('content.items', demoTenant)).toBe(4);
    expect(await count('finance.expenses', demoTenant)).toBe(4);
    expect(await count('ai.tasks', demoTenant)).toBe(1);
    // The real tenant is untouched.
    for (const t of ['crm.contacts', 'content.items', 'finance.expenses', 'ai.tasks', 'ai.agents']) expect(await count(t, realTenant)).toBe(0);
    // Sample data is labelled, the task waits for a person, one draft waits for review.
    const contacts = (await http.get('/api/v1/crm/contacts').set(as(demoTenant)).expect(200)).body as Row;
    const list = (Array.isArray(contacts) ? contacts : contacts.items) as Row[];
    expect(list.every((c) => String(c.name).endsWith('(mẫu)'))).toBe(true);
    const [task] = await db`SELECT status FROM ai.tasks WHERE tenant_id = ${demoTenant}`;
    expect(task!.status).toBe('pending');
    const [review] = await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${demoTenant} AND status = 'in_review'`;
    expect(review!.n).toBe(1);
    // No orders or revenue are invented.
    expect(await count('commerce.orders', demoTenant)).toBe(0);
    // Every change is in the audit log as the owner.
    const [audited] = await db`SELECT count(*)::int AS n FROM security.audit_logs WHERE tenant_id = ${demoTenant} AND action LIKE 'crm.%'`;
    expect(audited!.n).toBeGreaterThanOrEqual(6);
    expect(monthOf('2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('lists the 40 centers with what is not activated yet, read from real connections', async () => {
    const a = (await http.get('/api/v1/demo/acceptance').set(as(demoTenant)).expect(200)).body as AcceptanceResponse;
    expect(a.isDemo).toBe(true);
    expect(a.centers.map((c) => c.code)).toEqual(Array.from({ length: 40 }, (_, i) => `M${String(i + 1).padStart(2, '0')}`));
    expect(a.centers.map((c) => c.code)).toEqual(MARIS_CENTERS.map((c) => c.code));
    expect(Object.values(a.readiness).every((v) => v === false)).toBe(true);
    const m17 = a.centers.find((c) => c.code === 'M17')!;
    expect(m17.missing).toEqual(['meta']);
    expect(a.centers.find((c) => c.code === 'M01')!.missing).toEqual([]);
    expect(a.summary).toMatchObject({ total: 40, pass: 0, fail: 0, skip: 0, open: 40 });
    expect(a.summary.notActivated).toBe(a.centers.filter((c) => c.needs.length > 0).length);

    // Adding an AI provider activates the centers that need only AI.
    const res = await http
      .post('/api/v1/ai/providers')
      .set(as(demoTenant))
      .send({ name: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', defaultModel: 'llama3' });
    expect([res.status, res.body.error ?? null]).toEqual([201, null]);
    const b = (await http.get('/api/v1/demo/acceptance').set(as(demoTenant)).expect(200)).body as AcceptanceResponse;
    expect(b.readiness.ai).toBe(true);
    expect(b.centers.find((c) => c.code === 'M03')!.missing).toEqual([]);
    expect(b.summary.notActivated).toBeLessThan(a.summary.notActivated);
    // Readiness is per tenant: the real tenant still has no provider.
    const c = (await http.get('/api/v1/demo/acceptance').set(as(realTenant)).expect(200)).body as AcceptanceResponse;
    expect(c.readiness.ai).toBe(false);
    expect(c.isDemo).toBe(false);
  });

  it('records the owner verdict per center, audited; members can read but not decide', async () => {
    const put = (center: string, body: unknown, t = token) => http.put(`/api/v1/demo/acceptance/${center}`).set(as(demoTenant, t)).send(body as object);
    const r = (await put('M01', { status: 'pass', note: 'Số liệu rõ ràng' }).expect(200)).body as AcceptanceResponse;
    expect(r.centers[0]!.verdict).toMatchObject({ status: 'pass', note: 'Số liệu rõ ràng', decidedByName: OWNER.displayName });
    expect(r.summary).toMatchObject({ pass: 1, open: 39 });
    // A center that is not accepted needs a reason.
    const noReason = await put('M17', { status: 'fail' }).expect(400);
    expect(noReason.body.error.code).toBe('VALIDATION_FAILED');
    await put('M17', { status: 'fail', note: 'Chưa kết nối được Page' }).expect(200);
    // Deciding again replaces the verdict; the audit log keeps both.
    const again = (await put('M17', { status: 'skip', note: 'Để sau khi có Page' }).expect(200)).body as AcceptanceResponse;
    expect(again.centers.find((c) => c.code === 'M17')!.verdict!.status).toBe('skip');
    expect(again.summary).toMatchObject({ pass: 1, fail: 0, skip: 1, open: 38 });
    const audits = await db`SELECT metadata FROM security.audit_logs WHERE tenant_id = ${demoTenant} AND action = 'demo.acceptance_recorded' ORDER BY seq`;
    expect(audits.map((x) => [x.metadata.center, x.metadata.status, x.metadata.previous])).toEqual([
      ['M01', 'pass', null],
      ['M17', 'fail', null],
      ['M17', 'skip', 'fail'],
    ]);
    // Bad input.
    await put('M41', { status: 'pass' }).expect(400);
    await put('M00', { status: 'pass' }).expect(400);
    await put('M02', { status: 'ok' }).expect(400);
    await put('M02', { status: 'pass', note: 'x'.repeat(2001) }).expect(400);
    await put('M02', { status: 'pass', extra: 1 }).expect(400);

    // A member sees the list and the verdicts but cannot record one.
    const roles = (await http.get('/api/v1/roles').set(as(demoTenant)).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as(demoTenant))
      .send({ email: 's49.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;
    const seen = (await http.get('/api/v1/demo/acceptance').set(as(demoTenant, memberToken)).expect(200)).body as AcceptanceResponse;
    expect(seen.summary.pass).toBe(1);
    await put('M02', { status: 'pass' }, memberToken).expect(403);
    // Verdicts are per tenant (row-level security): the real tenant has none.
    const real = (await http.get('/api/v1/demo/acceptance').set(as(realTenant)).expect(200)).body as AcceptanceResponse;
    expect(real.summary.open).toBe(40);
    // The administrator role has the permission, the manager role does not.
    const perms = await db`SELECT r.key FROM identity.role_permissions rp JOIN identity.roles r ON r.id = rp.role_id WHERE rp.tenant_id = ${demoTenant} AND rp.permission_key = 'acceptance.manage' ORDER BY r.key`;
    expect(perms.map((p) => p.key)).toEqual(['administrator', 'owner']);
    // Without a session nothing is shown.
    await http.get('/api/v1/demo/acceptance').set('X-Tenant-Id', demoTenant).expect(401);
  });

  it('keeps the verdict table under row-level security', async () => {
    const [rls] = await db`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'demo.acceptance'::regclass`;
    expect(rls).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
    await expect(db`INSERT INTO demo.acceptance (tenant_id, center, status, decided_by) SELECT ${demoTenant}, 'M41', 'pass', id FROM identity.users LIMIT 1`).rejects.toThrow();
  });
});
