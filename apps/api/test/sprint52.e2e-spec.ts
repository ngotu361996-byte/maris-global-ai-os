import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 52 (Media AI, Sprint A): edit plans. A plan of fixed media skills for one usable image, a
 * small preview from a worker with the Media AI container, a decision by someone with
 * content.approve, then the full edit, which becomes a new image item in draft.
 */
const OWNER = {
  email: 'owner52@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Ảnh AI',
};
// A PNG header that says 1080×1080; a different tail gives each upload its own content hash.
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);
const beat = (capabilities: string[]) => ({
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities,
});

describe('Sprint 52 (e2e): edit plans for AI image editing', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let managerToken = '';
  let memberToken = '';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const agent = (key: string) => ({ 'X-Maris-Device': key });
  const upload = (path: string, name: string, data: Buffer, headers: Record<string, string> = as()) =>
    http
      .post(path)
      .set(headers)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const claim = async (key: string) =>
    (await http.post('/api/v1/agent/jobs/claim').set(agent(key)).send({}).expect(200)).body.job;
  const result = (jobId: string, stage: string, data: Buffer, key: string) =>
    upload(`/api/v1/agent/jobs/${jobId}/edit-result?stage=${stage}`, `${stage}.png`, data, agent(key));
  const ids = { photo: '', other: '', banned: '', text: '', plan: '', previewJob: '', job: '', item: '' };
  const AI = { id: '', key: '' };
  const OLD = { id: '', key: '' };

  async function device(name: string, caps: string[]) {
    const c = (await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)).body;
    const p = (
      await http.post('/api/v1/agent/pair').send({ pairing: c.pairing, info: { hostname: name } }).expect(200)
    ).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat(caps)).expect(200);
    return { id: c.device.id as string, key: p.token as string };
  }
  async function invite(email: string, role: string) {
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email, roleId: roles.find((x) => x.key === role)!.id })
      .expect(201);
    return (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: role })
        .expect(200)
    ).body.token as string;
  }

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0]
      .tenantId;
    ids.photo = (await upload(`${C}/assets/upload?rightsStatus=owned&title=Túi xách nâu`, 'tui.png', png('a'))).body.id;
    ids.other = (await upload(`${C}/assets/upload?rightsStatus=owned`, 'khac.png', png('b'))).body.id;
    ids.banned = (await upload(`${C}/assets/upload?rightsStatus=restricted`, 'x.png', png('c'))).body.id;
    ids.text = (
      await http.post(`${C}/assets`).set(as()).send({ title: 'Ghi chú', kind: 'text', body: 'Nội dung' }).expect(201)
    ).body.id;
    Object.assign(AI, await device('AI-01', ['diagnostics', 'media.image', 'media.ai.image']));
    Object.assign(OLD, await device('MEDIA-02', ['diagnostics', 'media.image']));
    managerToken = await invite('s52.manager@example.com', 'manager');
    memberToken = await invite('s52.member@example.com', 'member');
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('accepts a plan only from a recipe or valid steps, for a usable image, from content.manage', async () => {
    const make = (id: string, body: object, t = token) => http.post(`${C}/assets/${id}/edit-plans`).set(as(t)).send(body);
    await make(ids.photo, {}).expect(400);
    await make(ids.photo, { recipe: 'transparent_png', steps: [{ skill: 'img.remove_bg' }] }).expect(400);
    await make(ids.photo, { recipe: 'poster' }).expect(400);
    await make(ids.photo, { steps: [] }).expect(400);
    await make(ids.photo, { steps: [{ skill: 'img.shell', params: {} }] }).expect(400);
    await make(ids.photo, { steps: [{ skill: 'img.upscale', params: { scale: 3 } }] }).expect(400);
    await make(ids.photo, { steps: [{ skill: 'img.upscale', params: { onlyBelow: 4096 } }] }).expect(400);
    await make(ids.photo, { steps: [{ skill: 'img.remove_bg' }, { skill: 'img.remove_bg' }] }).expect(400);
    const notLast = await make(ids.photo, {
      steps: [{ skill: 'img.resize_platform', params: { preset: 'story' } }, { skill: 'img.remove_bg' }],
    }).expect(400);
    expect(JSON.stringify(notLast.body)).toContain('bước cuối');
    await make(ids.photo, { steps: [{ skill: 'img.resize_platform', params: { preset: 'original' } }] }).expect(400);
    expect((await make(ids.text, { recipe: 'transparent_png' }).expect(400)).body.error.code).toBe('MEDIA_NOT_IMAGE');
    expect((await make(ids.banned, { recipe: 'transparent_png' }).expect(400)).body.error.code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    await make(ids.photo, { recipe: 'transparent_png' }, memberToken).expect(403);
    // Not from the jobs screen, where the image's rights and the plan are not checked.
    const direct = await http
      .post('/api/v1/worker-jobs')
      .set(as())
      .send({
        kind: 'media.ai.image',
        input: { planId: ids.photo, assetId: ids.photo, steps: [{ skill: 'img.remove_bg' }], format: 'png', preview: false },
      })
      .expect(400);
    expect(direct.body.error.code).toBe('JOB_KIND_INTERNAL');

    const plan = (await make(ids.photo, { recipe: 'marketplace_standard' }, managerToken).expect(201)).body;
    ids.plan = plan.id;
    ids.previewJob = plan.previewJob.id;
    expect(plan).toMatchObject({
      assetId: ids.photo,
      title: 'Ảnh sàn thương mại chuẩn',
      recipe: 'marketplace_standard',
      format: 'jpeg',
      status: 'previewing',
      preview: null,
      previewJob: { status: 'queued' },
      job: null,
      item: null,
      createdByName: 'manager',
    });
    expect(plan.steps.map((s: { skill: string }) => s.skill)).toEqual([
      'img.remove_bg',
      'img.background',
      'img.upscale',
      'img.resize_platform',
    ]);
    const list = (await http.get(`${C}/assets/${ids.photo}/edit-plans`).set(as(memberToken)).expect(200)).body;
    expect(list.plans.map((p: { id: string }) => p.id)).toEqual([ids.plan]);
    expect(list.workers).toEqual([{ id: AI.id, name: 'AI-01', online: true }]);
  });

  it('gives the preview job only to a worker with Media AI, with only its own image', async () => {
    expect(await claim(OLD.key)).toBeNull();
    const job = await claim(AI.key);
    expect(job).toMatchObject({
      id: ids.previewJob,
      kind: 'media.ai.image',
      input: { planId: ids.plan, assetId: ids.photo, format: 'jpeg', preview: true },
    });
    expect(job.input.steps).toHaveLength(4);
    const file = (assetId: string, key: string) =>
      http.get(`/api/v1/agent/jobs/${ids.previewJob}/files/${assetId}`).set(agent(key));
    await file(ids.photo, AI.key).expect(200);
    await file(ids.other, AI.key).expect(404);
    await file(ids.photo, OLD.key).expect(403);
  });

  it('keeps the preview with the plan; nothing is approved before it is seen', async () => {
    const approve = (t = token) => http.post(`${C}/edit-plans/${ids.plan}/approve`).set(as(t)).send({});
    expect((await approve().expect(409)).body.error.code).toBe('EDIT_PLAN_STATE');
    expect((await http.get(`${C}/edit-plans/${ids.plan}/preview`).set(as()).expect(404)).body.error.code).toBe(
      'EDIT_PREVIEW_NOT_READY',
    );
    expect((await result(ids.previewJob, 'final', png('p'), AI.key).expect(400)).body.error.code).toBe(
      'EDIT_STAGE_NOT_IN_JOB',
    );
    await result(ids.previewJob, 'other', png('p'), AI.key).expect(400);
    expect((await result(ids.previewJob, 'preview', Buffer.from('<svg/>'), AI.key).expect(415)).body.error.code).toBe(
      'MEDIA_OUTPUT_NOT_IMAGE',
    );
    await result(ids.previewJob, 'preview', png('p'), OLD.key).expect(403);
    await result(ids.previewJob, 'preview', png('p'), '').expect(401);
    expect((await result(ids.previewJob, 'preview', png('p'), AI.key).expect(201)).body).toEqual({
      planId: ids.plan,
      itemId: null,
      duplicate: false,
    });
    expect((await result(ids.previewJob, 'preview', png('p2'), AI.key).expect(201)).body.duplicate).toBe(true);

    const plan = (await http.get(`${C}/edit-plans/${ids.plan}`).set(as(memberToken)).expect(200)).body;
    expect(plan).toMatchObject({ status: 'ready', preview: { width: 1080, height: 1080 } });
    const pic = await http.get(`${C}/edit-plans/${ids.plan}/preview`).set(as(memberToken)).buffer(true).expect(200);
    expect(pic.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(pic.body as Buffer, png('p'))).toBe(0);
    expect(pic.headers['content-security-policy']).toContain('sandbox');

    // Approving takes content.approve: a manager can make plans but not approve them.
    await approve(managerToken).expect(403);
    await approve(memberToken).expect(403);
  });

  it('runs the full edit after approval and saves it once as a new image item in draft', async () => {
    await http
      .post(`/api/v1/agent/jobs/${ids.previewJob}/finish`)
      .set(agent(AI.key))
      .send({ status: 'completed', result: {} })
      .expect(200);
    const approved = (
      await http.post(`${C}/edit-plans/${ids.plan}/approve`).set(as()).send({ note: 'Đẹp, làm bản đầy đủ' }).expect(200)
    ).body;
    expect(approved).toMatchObject({
      status: 'approved',
      decidedByName: 'Chủ cửa hàng',
      decisionNote: 'Đẹp, làm bản đầy đủ',
      job: { status: 'queued' },
    });
    ids.job = approved.job.id;
    await http.post(`${C}/edit-plans/${ids.plan}/approve`).set(as()).send({}).expect(409);
    await http.post(`${C}/edit-plans/${ids.plan}/reject`).set(as()).send({ note: 'muộn' }).expect(409);

    const job = await claim(AI.key);
    expect(job).toMatchObject({ id: ids.job, input: { planId: ids.plan, preview: false } });
    expect((await result(ids.job, 'preview', png('f'), AI.key).expect(400)).body.error.code).toBe('EDIT_STAGE_NOT_IN_JOB');
    expect(
      (await result(ids.job, 'final', Buffer.from('%PDF-1.4 tài liệu'), AI.key).expect(415)).body.error.code,
    ).toBe('MEDIA_OUTPUT_NOT_IMAGE');
    const saved = (await result(ids.job, 'final', png('f'), AI.key).expect(201)).body;
    expect(saved).toMatchObject({ planId: ids.plan, duplicate: false });
    ids.item = saved.itemId;
    expect((await result(ids.job, 'final', png('f2'), AI.key).expect(201)).body).toEqual({
      planId: ids.plan,
      itemId: ids.item,
      duplicate: true,
    });

    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({
      title: 'Túi xách nâu · Ảnh sàn thương mại chuẩn',
      kind: 'image',
      status: 'draft',
      currentVersion: 1,
      tags: ['media-ai', 'marketplace_standard'],
    });
    expect(item.versions[0]).toMatchObject({ version: 1, workerJobId: ids.job });
    expect(item.versions[0].note).toContain('Media AI trên AI-01: Tách nền → Nền màu → Phóng to, làm nét → Cỡ theo nền tảng');
    expect(item.versions[0].sources.map((s: { id: string }) => s.id)).toEqual([ids.photo]);

    await http
      .post(`/api/v1/agent/jobs/${ids.job}/finish`)
      .set(agent(AI.key))
      .send({ status: 'completed', result: {} })
      .expect(200);
    const plan = (await http.get(`${C}/edit-plans/${ids.plan}`).set(as()).expect(200)).body;
    expect(plan).toMatchObject({ status: 'done', item: { id: ids.item, status: 'draft' } });
  });

  it('a rejected plan needs a reason, stops its preview and cannot be approved', async () => {
    const plan = (
      await http
        .post(`${C}/assets/${ids.other}/edit-plans`)
        .set(as())
        .send({ title: 'Chỉ tách nền', steps: [{ skill: 'img.remove_bg' }], format: 'png' })
        .expect(201)
    ).body;
    expect(plan).toMatchObject({ title: 'Chỉ tách nền', recipe: null, format: 'png' });
    expect((await http.post(`${C}/edit-plans/${plan.id}/reject`).set(as()).send({}).expect(400)).body.error.code).toBe(
      'EDIT_PLAN_NOTE_REQUIRED',
    );
    await http.post(`${C}/edit-plans/${plan.id}/reject`).set(as(managerToken)).send({ note: 'không' }).expect(403);
    const rejected = (
      await http.post(`${C}/edit-plans/${plan.id}/reject`).set(as()).send({ note: 'Không cần tách nền ảnh này' }).expect(200)
    ).body;
    expect(rejected).toMatchObject({
      status: 'rejected',
      decisionNote: 'Không cần tách nền ảnh này',
      previewJob: { status: 'cancelled' },
    });
    await http.post(`${C}/edit-plans/${plan.id}/approve`).set(as()).send({}).expect(409);
    await http.post(`${C}/edit-plans/${plan.id}/preview`).set(as()).expect(409);
  });

  it('makes the preview again only after the last one failed', async () => {
    const plan = (
      await http.post(`${C}/assets/${ids.photo}/edit-plans`).set(as()).send({ recipe: 'transparent_png' }).expect(201)
    ).body;
    await http.post(`${C}/edit-plans/${plan.id}/preview`).set(as()).expect(409);
    const job = await claim(AI.key);
    expect(job.id).toBe(plan.previewJob.id);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(AI.key))
      .send({ status: 'failed', errorCode: 'MEDIA_AI_UNAVAILABLE', errorMessage: 'Máy này chưa cài Media AI' })
      .expect(200);
    const after = (await http.get(`${C}/edit-plans/${plan.id}`).set(as()).expect(200)).body;
    expect(after.previewJob).toMatchObject({ status: 'failed', errorMessage: 'Máy này chưa cài Media AI' });
    await http.post(`${C}/edit-plans/${plan.id}/preview`).set(as(memberToken)).expect(403);
    const again = (await http.post(`${C}/edit-plans/${plan.id}/preview`).set(as()).expect(200)).body;
    expect(again.previewJob.id).not.toBe(job.id);
    expect(again.previewJob.status).toBe('queued');
  });

  it('keeps plans to their tenant and audits every step', async () => {
    const other = (
      await http
        .post('/api/v1/auth/tenants')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Công ty khác 52' })
        .expect(201)
    ).body;
    const otherId = (other.tenant?.id ?? other.id) as string;
    const outside = { Authorization: `Bearer ${token}`, 'X-Tenant-Id': otherId };
    await http.get(`${C}/edit-plans/${ids.plan}`).set(outside).expect(404);
    await http.get(`${C}/edit-plans/${ids.plan}/preview`).set(outside).expect(404);
    await http.post(`${C}/edit-plans/${ids.plan}/approve`).set(outside).send({}).expect(404);
    await http.get(`${C}/assets/${ids.photo}/edit-plans`).set(outside).expect(404);

    const rows = await db`SELECT action FROM security.audit_logs
      WHERE tenant_id = ${tenantId} AND target_type = 'content_edit_plan' AND target_id = ${ids.plan} ORDER BY id`;
    expect(rows.map((r) => r.action)).toEqual([
      'content.edit_plan.created',
      'content.edit_plan.preview_saved',
      'content.edit_plan.approved',
      'content.edit_plan.output_saved',
    ]);
    const actions = (await db`SELECT DISTINCT action FROM security.audit_logs WHERE tenant_id = ${tenantId} AND action LIKE 'content.edit_plan.%'`).map(
      (r) => r.action,
    );
    expect(actions).toEqual(expect.arrayContaining(['content.edit_plan.rejected', 'content.edit_plan.preview_retried']));
  });
});
