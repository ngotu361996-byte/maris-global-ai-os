import type { INestApplication } from '@nestjs/common';
import postgres from 'postgres';
import request from 'supertest';
import { CREATIVE_BRIEF, CREATIVE_PLANS_MAX } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, APP_URL, resetDatabase, startApp } from './helpers';

/**
 * Sprint 84 (Media AI): a plan of the AI Creative Director is kept. A person can leave the page,
 * come back to the plan, tick the steps they have done, and remove the plan. Ticking runs nothing.
 */
const OWNER = {
  email: 'owner84@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Kế Hoạch',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const MISSING = '019b0000-0000-7000-8000-000000000000';

describe('Sprint 84 (e2e): the plans of the AI Creative Director are kept', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let memberToken = '';
  let tenantId = '';
  const as = (t = token, tenant = tenantId) => ({
    Authorization: `Bearer ${t}`,
    'X-Tenant-Id': tenant,
  });
  const C = '/api/v1/content';
  const brief = (text: string) =>
    http.post(`${C}/creative-brief`).set(as()).send({ request: text });
  const plans = (t = token, tenant = tenantId) =>
    http.get(`${C}/creative-plans`).set(as(t, tenant));
  const mark = (id: string, body: object, t = token, tenant = tenantId) =>
    http.patch(`${C}/creative-plans/${id}`).set(as(t, tenant)).send(body);
  const audits = async (action: string) =>
    db`SELECT target_id, metadata FROM security.audit_logs
       WHERE action = ${action} AND tenant_id = ${tenantId} ORDER BY created_at, id`;
  const count = async (table: 'content.items' | 'infra.worker_jobs') =>
    (
      await db.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenantId])
    )[0]!.n as number;
  let photo = '';
  let first = '';
  let second = '';

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as {
      id: string;
      key: string;
    }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's84.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    photo = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Phao câu đỏ`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'phao.png')
        .send(Buffer.from(PNG_HEX, 'hex'))
        .expect(201)
    ).body.id;
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-84' })
        .expect(201)
    ).body.reference;
    await http
      .post('/api/v1/ai/providers')
      .set(as())
      .send({
        name: 'A',
        kind: 'openai',
        baseUrl: `${fake.baseUrl}/a`,
        secretRef,
        defaultModel: 'A-model',
      })
      .expect(201);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('keeps a plan with steps and lists the newest first; a plan without steps is not kept', async () => {
    expect((await plans().expect(200)).body).toEqual([]);
    await http.get(`${C}/creative-plans`).expect(401);

    fake.reply = () =>
      JSON.stringify({
        summary: 'Tách nền rồi làm video.',
        steps: [
          { tool: 'img.remove_bg', file: 1, note: 'Tách nền phao', count: 1 },
          { tool: 'vid.image_to_video', file: 1, note: 'Phao nổi nhẹ', count: 2, seconds: 5 },
        ],
      });
    const made = (await brief('Làm 2 video dọc cho phao câu đỏ').expect(200)).body;
    first = made.id;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(made.request).toBe('Làm 2 video dọc cho phao câu đỏ');
    expect(new Date(made.createdAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(made.steps.map((s: { done: boolean }) => s.done)).toEqual([false, false]);

    fake.reply = () => '{"summary":"Kho chưa có ảnh áo mưa.","steps":[]}';
    const empty = (await brief('Làm banner cho áo mưa trẻ em').expect(200)).body;
    expect(empty.id).toBeNull();
    expect(empty.steps).toEqual([]);

    fake.reply = () =>
      JSON.stringify({
        summary: 'Chỉnh sáng ảnh.',
        steps: [{ tool: 'img.relight', file: 1, note: 'Sáng hơn', count: 1 }],
      });
    second = (await brief('Chỉnh sáng ảnh phao câu đỏ cho đẹp').expect(200)).body.id;

    const list = (await plans().expect(200)).body;
    expect(list.map((p: { id: string }) => p.id)).toEqual([second, first]);
    // What is listed is what was answered when the plan was made.
    expect(list[1]).toEqual(made);
    expect(list[1].steps[1]).toMatchObject({
      tool: 'vid.image_to_video',
      assetId: photo,
      assetTitle: 'Phao câu đỏ',
      count: 2,
      seconds: 5,
      costUsd: 0.94,
      done: false,
    });
    // A member may read the plans (content.read).
    expect((await plans(memberToken).expect(200)).body).toHaveLength(2);

    const drafted = await audits('content.creative_brief.drafted');
    expect(drafted.map((a) => a.target_id)).toEqual([first, tenantId, second]);
  });

  it('ticks and unticks a step, runs nothing, and writes the audit only on a change', async () => {
    const before = { items: await count('content.items'), jobs: await count('infra.worker_jobs') };
    await http.patch(`${C}/creative-plans/${first}`).send({ step: 0, done: true }).expect(401);
    await mark(first, { step: 0, done: true }, memberToken).expect(403);
    await mark(first, {}).expect(400);
    await mark(first, { step: 0 }).expect(400);
    await mark(first, { step: -1, done: true }).expect(400);
    await mark(first, { step: CREATIVE_BRIEF.stepsMax, done: true }).expect(400);
    await mark(first, { step: 0, done: 'yes' }).expect(400);
    await mark(first, { step: 0, done: true, note: 'x' }).expect(400);
    await mark('not-a-uuid', { step: 0, done: true }).expect(400);
    expect((await mark(MISSING, { step: 0, done: true }).expect(404)).body.error.code).toBe(
      'CREATIVE_PLAN_NOT_FOUND',
    );
    expect((await mark(first, { step: 2, done: true }).expect(404)).body.error.code).toBe(
      'CREATIVE_STEP_NOT_FOUND',
    );

    const ticked = (await mark(first, { step: 1, done: true }).expect(200)).body;
    expect(ticked.id).toBe(first);
    expect(ticked.steps.map((s: { done: boolean }) => s.done)).toEqual([false, true]);
    // The rest of the step is as it was.
    expect(ticked.steps[1]).toMatchObject({ tool: 'vid.image_to_video', note: 'Phao nổi nhẹ' });
    // Ticking what is ticked changes nothing and is not written again.
    await mark(first, { step: 1, done: true }).expect(200);
    expect(await audits('content.creative_plan.step_done')).toHaveLength(1);
    expect((await audits('content.creative_plan.step_done'))[0]).toMatchObject({
      target_id: first,
      metadata: { step: 1, tool: 'vid.image_to_video', assetId: photo },
    });

    await mark(first, { step: 0, done: true }).expect(200);
    const unticked = (await mark(first, { step: 1, done: false }).expect(200)).body;
    expect(unticked.steps.map((s: { done: boolean }) => s.done)).toEqual([true, false]);
    expect(await audits('content.creative_plan.step_undone')).toHaveLength(1);

    const list = (await plans().expect(200)).body;
    expect(list[1].steps.map((s: { done: boolean }) => s.done)).toEqual([true, false]);
    // The other plan is untouched, and the order does not change with a tick.
    expect(list[0]).toMatchObject({ id: second, steps: [{ done: false }] });

    expect(await count('content.items')).toBe(before.items);
    expect(await count('infra.worker_jobs')).toBe(before.jobs);
  });

  it('keeps the plans of one company away from another (RLS)', async () => {
    const appSql = postgres(APP_URL, { max: 1, onnotice: () => {} });
    const seenBy = (tenant: string) =>
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenant}, true)`;
        return (await tx`SELECT count(*)::int AS n FROM content.creative_plans`)[0]!.n as number;
      });
    expect(await seenBy(tenantId)).toBe(2);
    expect(await seenBy(MISSING)).toBe(0);
    await appSql.end();
    // A company the person is not a member of: refused before any plan is read.
    await plans(token, MISSING).expect(403);
    await mark(first, { step: 0, done: false }, token, MISSING).expect(403);
  });

  it('removes a plan and leaves the files alone; lists no more than the limit', async () => {
    await http.delete(`${C}/creative-plans/${second}`).expect(401);
    await http.delete(`${C}/creative-plans/${second}`).set(as(memberToken)).expect(403);
    await http.delete(`${C}/creative-plans/${MISSING}`).set(as()).expect(404);
    await http.delete(`${C}/creative-plans/${first}`).set(as()).expect(204);
    await http.delete(`${C}/creative-plans/${first}`).set(as()).expect(404);
    expect((await plans().expect(200)).body.map((p: { id: string }) => p.id)).toEqual([second]);
    const [gone] = await audits('content.creative_plan.deleted');
    expect(gone).toMatchObject({
      target_id: first,
      metadata: { request: 'Làm 2 video dọc cho phao câu đỏ', steps: 2, done: 1 },
    });
    await http.get(`${C}/assets/${photo}`).set(as()).expect(200);

    const [row] = await db`SELECT * FROM content.creative_plans WHERE id = ${second}`;
    for (let i = 0; i < CREATIVE_PLANS_MAX + 2; i++)
      await db`
        INSERT INTO content.creative_plans ${db({
          ...row,
          id: `019b0000-0000-7000-8000-${String(i).padStart(12, '0')}`,
          request: `Kế hoạch cũ ${i}`,
          steps: db.json(row!.steps),
          created_at: new Date(Date.now() - (i + 1) * 60_000),
        })}`;
    const list = (await plans().expect(200)).body;
    expect(list).toHaveLength(CREATIVE_PLANS_MAX);
    expect(list[0].id).toBe(second);
    expect(list[1].request).toBe('Kế hoạch cũ 0');
  });
});
