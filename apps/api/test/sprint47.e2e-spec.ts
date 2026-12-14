import type { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import request from 'supertest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REDIS_URL, admin, resetDatabase, startApp } from './helpers';
import { FakeAi, parseSse } from './fake-ai';
import { SCENARIOS } from './part40';
import { routes, type Route } from './routes';

/**
 * Regression for spec Part 40: the 32 required scenarios each have a test that proves them (the map
 * in part40.ts is checked here), the scenarios that had none get one, and the API contract (every
 * route, its permission and the shape of its errors) is pinned so a change to it is seen in review.
 */
const OWNER = { email: 'owner47@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Công ty A' };
const ROOT = join(__dirname, '..', '..', '..');
const CONTRACT = join(__dirname, 'api-contract.json');
/** Routes that read the raw body on purpose: each checks a signature or secret over exactly those bytes. */
const RAW_BODY = ['POST hooks/:tenantId/:connectorId', 'POST meta/webhook/:tenantId'];
/**
 * Partner portal routes with a body: PartnerGuard answers first (B2B off here, or no partner company),
 * so the body is never read. test/b2b2 sends them malformed bodies as a partner and expects 400.
 */
const PARTNER_BODY = ['POST partner/invites'];
const ID = '01900000-0000-7000-8000-00000000f047';
type Row = Record<string, any>;

describe('Sprint 47 (e2e): Part 40 regression and API contract', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let token: string;
  let tenantA: string;
  let memberToken: string;
  let providerA: string;
  let providerB: string;
  const fake = new FakeAi();
  const redis = new Redis(REDIS_URL);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const as = (t: string, tenant = tenantA) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenant });
  const freshLimits = async () => {
    const keys = await redis.keys('rl:*');
    if (keys.length) await redis.del(...keys);
  };

  async function chat(t: string, conversationId: string, content: string, tenant = tenantA) {
    const res = await http
      .post(`/api/v1/ai/conversations/${conversationId}/messages`)
      .set(as(t, tenant))
      .send({ content })
      .buffer(true)
      .parse((r, cb) => {
        let text = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (text += c));
        r.on('end', () => cb(null, text));
      });
    expect(res.status).toBe(200);
    return parseSse(res.body as string);
  }
  const newConversation = async (t = token, tenant = tenantA) =>
    (await http.post('/api/v1/ai/conversations').set(as(t, tenant)).send({}).expect(201)).body.id as string;

  async function waitFor(id: string, statuses: string[], ms = 8000) {
    const until = Date.now() + ms;
    for (;;) {
      const t = (await http.get(`/api/v1/ai/tasks/${id}`).set(as(token)).expect(200)).body;
      if (statuses.includes(t.status)) return t;
      if (Date.now() > until) throw new Error(`task ${id} stuck in ${t.status}`);
      await sleep(100);
    }
  }

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    await freshLimits();
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantA = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const secretRef = (await http.post('/api/v1/secrets').set(as(token)).send({ name: 'fake.api_key', value: 'sk-fake-key-47' }).expect(201)).body
      .reference;
    const add = async (name: string, path: string) =>
      (
        await http
          .post('/api/v1/ai/providers')
          .set(as(token))
          .send({ name, kind: 'openai', baseUrl: `${fake.baseUrl}/${path}`, secretRef, defaultModel: `${name}-model`, inputCostPerMtok: 10, outputCostPerMtok: 30 })
          .expect(201)
      ).body.id as string;
    providerA = await add('A', 'a');
    providerB = await add('B', 'b');
    const roles = (await http.get('/api/v1/roles').set(as(token)).expect(200)).body as Row[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as(token))
      .send({ email: 'member47@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'Thành viên' }).expect(200)
    ).body.token;
  });

  afterAll(async () => {
    await redis.quit();
    await app.close();
    await fake.stop();
  });

  describe('the 32 scenarios of Part 40', () => {
    const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    /** The text of one job of ci.yml, from its name to the next job. */
    const job = (name: string) => {
      const start = ci.search(new RegExp(`^  ${name}:$`, 'm'));
      if (start < 0) return null;
      const rest = ci.slice(start + 1);
      const end = rest.search(/^  [a-z][a-z0-9-]*:$/m);
      return end < 0 ? rest : rest.slice(0, end);
    };

    it('names all 32, in order, each with at least one proof', () => {
      expect(SCENARIOS.map((s) => s.n)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1));
      for (const s of SCENARIOS) expect([s.n, s.proofs.length > 0]).toEqual([s.n, true]);
    });

    it('points only at tests and CI steps that exist', () => {
      const missing: string[] = [];
      for (const s of SCENARIOS)
        for (const p of s.proofs) {
          if (p.file) {
            const path = p.file.includes('/') ? join(ROOT, p.file) : join(__dirname, p.file);
            const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
            // The exact title, as an it() argument, so a renamed or deleted test is caught.
            if (!text.includes(`'${p.test}'`)) missing.push(`${s.n}: ${p.file} › ${p.test}`);
          }
          if (p.ci) {
            const block = job(p.ci);
            if (!block || !block.includes(p.step!)) missing.push(`${s.n}: ci ${p.ci} › ${p.step}`);
          }
          if (!p.file && !p.ci) missing.push(`${s.n}: empty proof`);
        }
      expect(missing).toEqual([]);
    });
  });

  describe('scenario 1: a new tenant', () => {
    let tenantB: string;

    it('lets a signed-in person start a new tenant and become its Owner', async () => {
      await freshLimits();
      const res = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: 'Công ty B' }).expect(201);
      expect(res.body).toMatchObject({ name: 'Công ty B', slug: expect.stringMatching(/^cong-ty-b-/) });
      tenantB = res.body.id;
      const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(200)).body;
      expect(me.memberships.map((m: Row) => [m.tenantName, m.role]).sort()).toEqual([
        ['Công ty A', 'owner'],
        ['Công ty B', 'owner'],
      ]);
      const rolesA = (await http.get('/api/v1/roles').set(as(token)).expect(200)).body as Row[];
      const rolesB = (await http.get('/api/v1/roles').set(as(token, tenantB)).expect(200)).body as Row[];
      expect(rolesB.map((r) => r.key).sort()).toEqual(rolesA.filter((r) => r.builtin).map((r) => r.key).sort());

      const sql = admin();
      const audit = await sql`SELECT action, metadata FROM security.audit_logs WHERE tenant_id = ${tenantB} ORDER BY seq`;
      await sql.end();
      expect(audit.map((r) => r.action)).toEqual(['tenant.created', 'member.added']);
      expect(audit[0]!.metadata).toMatchObject({ name: 'Công ty B', via: 'self-service' });

      // A member of A, who manages nothing there, can start a tenant of their own too.
      const own = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${memberToken}`).send({ name: 'Cửa hàng riêng' }).expect(201);
      await http.get('/api/v1/roles').set(as(memberToken, own.body.id)).expect(200);
    });

    it('keeps the new tenant apart from the first one', async () => {
      await http.post('/api/v1/crm/contacts').set(as(token)).send({ name: 'Khách của A', phone: '0900000471' }).expect(201);
      await http.post('/api/v1/crm/contacts').set(as(token, tenantB)).send({ name: 'Khách của B', phone: '0900000472' }).expect(201);
      const inA = (await http.get('/api/v1/crm/contacts').set(as(token)).expect(200)).body as Row[];
      const inB = (await http.get('/api/v1/crm/contacts').set(as(token, tenantB)).expect(200)).body as Row[];
      expect(inA.map((c) => c.name)).toEqual(['Khách của A']);
      expect(inB.map((c) => c.name)).toEqual(['Khách của B']);
      // The member of A was never added to B.
      await http.get('/api/v1/crm/contacts').set(as(memberToken, tenantB)).expect(403);
    });

    it('checks the name, needs a session, and stops at the limit per person', async () => {
      await freshLimits();
      const bad = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: '  ' }).expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_FAILED');
      await http.post('/api/v1/auth/tenants').send({ name: 'Không ai' }).expect(401);

      // The owner has 2; add 18 more outside the API to reach 20.
      const owner = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.id as string;
      const sql = admin();
      for (let i = 0; i < 18; i++) {
        const t = `01900000-0000-7000-8000-0000004700${String(i).padStart(2, '0')}`;
        const r = `01900000-0000-7000-8000-0000004701${String(i).padStart(2, '0')}`;
        await sql`INSERT INTO identity.tenants (id, name, slug, created_by) VALUES (${t}, ${`T${i}`}, ${`t47-${i}`}, ${owner})`;
        await sql`INSERT INTO identity.roles (id, tenant_id, key, name, builtin) VALUES (${r}, ${t}, 'owner', 'Owner', true)`;
        await sql`INSERT INTO identity.tenant_members (tenant_id, user_id, role_id, created_by) VALUES (${t}, ${owner}, ${r}, ${owner})`;
      }
      await sql.end();
      const full = await http.post('/api/v1/auth/tenants').set('Authorization', `Bearer ${token}`).send({ name: 'Thứ 21' }).expect(409);
      expect(full.body.error.code).toBe('TENANT_LIMIT');
    });
  });

  describe('scenario 6: work given through chat', () => {
    it('turns a chat reply into a task that runs after approval and stays linked to the chat', async () => {
      const conv = await newConversation();
      const events = await chat(token, conv, 'Lên kế hoạch 3 bài đăng cho tuần sau');
      expect(events.at(-1).type).toBe('done');

      const task = (
        await http
          .post('/api/v1/ai/tasks')
          .set(as(token))
          .send({
            title: 'Ba bài đăng tuần sau',
            goal: 'Soạn 3 bài đăng theo kế hoạch trong cuộc trò chuyện',
            scope: 'Chỉ soạn nội dung',
            successCriteria: 'Có 3 bài',
            budgetUsd: 1,
            conversationId: conv,
          })
          .expect(201)
      ).body;
      expect(task).toMatchObject({ status: 'pending', conversationId: conv });
      const before = fake.count('/a');
      await sleep(200);
      expect(fake.count('/a')).toBe(before); // nothing runs before approval

      await http.post(`/api/v1/ai/tasks/${task.id}/approve`).set(as(token)).send({}).expect(200);
      const done = await waitFor(task.id, ['completed', 'failed']);
      expect(done).toMatchObject({ status: 'completed', conversationId: conv, result: 'Xin chào' });
    });

    it('refuses to link a task to a chat of another person or another tenant', async () => {
      const others = await newConversation(memberToken);
      const body = { title: 'X', goal: 'X', scope: 'X', successCriteria: 'X', budgetUsd: 1 };
      const notMine = await http.post('/api/v1/ai/tasks').set(as(token)).send({ ...body, conversationId: others }).expect(404);
      expect(notMine.body.error.code).toBe('AI_CONVERSATION_NOT_FOUND');
      // A chat of the owner's other tenant, used from tenant A.
      const tenantB = ((await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships as Row[]).find(
        (m) => m.tenantName === 'Công ty B',
      )!.tenantId;
      const inB = await newConversation(token, tenantB);
      const foreign = await http.post('/api/v1/ai/tasks').set(as(token)).send({ ...body, conversationId: inB }).expect(404);
      expect(foreign.body.error.code).toBe('AI_CONVERSATION_NOT_FOUND');
      await http.post('/api/v1/ai/tasks').set(as(token)).send({ ...body, conversationId: ID }).expect(404);
    });
  });

  describe('scenarios 15 and 16: pausing and restoring an API', () => {
    it('pauses an AI provider: work moves to the next one, and nothing goes to the paused one', async () => {
      await http.patch(`/api/v1/ai/providers/${providerA}`).set(as(token)).send({ enabled: false }).expect(200);
      const before = fake.count('/a');
      const events = await chat(token, await newConversation(), 'Chào bạn');
      expect(events.filter((e) => e.type === 'provider').map((e) => e.providerId)).toEqual([providerB]);
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { providerId: providerB } });
      expect(fake.count('/a')).toBe(before);
    });

    it('turns the provider back on: it is primary again', async () => {
      await http.patch(`/api/v1/ai/providers/${providerA}`).set(as(token)).send({ enabled: true }).expect(200);
      const events = await chat(token, await newConversation(), 'Chào lại');
      expect(events.filter((e) => e.type === 'provider').map((e) => e.providerId)).toEqual([providerA]);
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { providerId: providerA } });
    });
  });

  describe('API contract', () => {
    let all: Route[];
    const line = (r: Route) => `${r.method} ${r.path} ${r.permission ?? (r.guards.includes('AuthGuard') ? 'USER' : 'PUBLIC')}`;

    beforeAll(() => {
      all = routes(app);
    });

    it('matches the reviewed list of routes and permissions', () => {
      const now = all.map(line);
      if (process.env.UPDATE_API_CONTRACT === '1') writeFileSync(CONTRACT, `${JSON.stringify(now, null, 2)}\n`);
      const pinned = JSON.parse(readFileSync(CONTRACT, 'utf8')) as string[];
      // Run with UPDATE_API_CONTRACT=1 to accept a change; the diff of api-contract.json is then reviewed.
      expect({ added: now.filter((l) => !pinned.includes(l)), removed: pinned.filter((l) => !now.includes(l)) }).toEqual({ added: [], removed: [] });
    });

    it('checks every request body with a schema, except the signed webhooks', () => {
      expect(all.filter((r) => r.body === 'raw').map((r) => `${r.method} ${r.path}`)).toEqual(RAW_BODY);
      expect(all.filter((r) => r.body === 'zod').length).toBeGreaterThan(130);
    });

    it('answers a malformed body with 400 and the error shape, on every route that takes one', async () => {
      const wrong: string[] = [];
      let n = 0;
      for (const r of all.filter((x) => x.body === 'zod' && !PARTNER_BODY.includes(`${x.method} ${x.path}`))) {
        if (n++ % 40 === 0) await freshLimits();
        const res = await (http as any)
          [r.method.toLowerCase()](`/api/v1/${r.path.replace(/:[A-Za-z]+/g, ID)}`)
          .set(as(token))
          .set('Content-Type', 'application/json')
          .send('[1,2,3]');
        const e = res.body?.error;
        const ok =
          res.status === 400 && e?.code === 'VALIDATION_FAILED' && typeof e.message === 'string' && Object.keys(res.body).length === 1;
        if (!ok) wrong.push(`${r.method} ${r.path} → ${res.status} ${e?.code ?? JSON.stringify(res.body).slice(0, 80)}`);
      }
      expect(wrong).toEqual([]);
    });
  });
});
