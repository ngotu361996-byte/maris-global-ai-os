import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 69 (Media AI, Sprint D, first part): an edit plan may place its subject, once its
 * background is removed, on another picture of the library (skill img.scene). The background is
 * checked like the source, the Worker may read it, and only a Worker that knows the skill gets
 * the job.
 */
const OWNER = {
  email: 'owner69@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Ảnh Nền',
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
const OLD_CAPS = ['diagnostics', 'media.image', 'media.ai.image'];
const NEW_CAPS = [...OLD_CAPS, 'media.ai.image.scene'];

describe('Sprint 69 (e2e): an edit plan places the subject on a background of the library', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const agent = (key: string) => ({ 'X-Maris-Device': key });
  const upload = (
    path: string,
    name: string,
    data: Buffer,
    headers: Record<string, string> = as(),
  ) =>
    http
      .post(path)
      .set(headers)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const claim = async (key: string, capabilities: string[]) =>
    (await http.post('/api/v1/agent/jobs/claim').set(agent(key)).send({ capabilities }).expect(200))
      .body.job;
  const ids = { photo: '', table: '', other: '', banned: '', text: '', plan: '', previewJob: '' };
  const OLD = { id: '', key: '' };
  const NEW = { id: '', key: '' };
  const P = () => `${C}/assets/${ids.photo}/edit-plans`;
  const scene = (assetId: string, more: object = {}) => [
    { skill: 'img.remove_bg' },
    { skill: 'img.scene', params: { assetId, ...more } },
  ];

  async function device(name: string, caps: string[]) {
    const c = (
      await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)
    ).body;
    const p = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: name } })
        .expect(200)
    ).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat(caps)).expect(200);
    return { id: c.device.id as string, key: p.token as string };
  }

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const up = async (query: string, name: string, tag: string) =>
      (await upload(`${C}/assets/upload?${query}`, name, png(tag)).expect(201)).body.id as string;
    ids.photo = await up('rightsStatus=owned&title=Túi xách nâu', 'tui.png', 'a');
    ids.table = await up('rightsStatus=owned&title=Mặt bàn gỗ', 'ban.png', 'b');
    ids.other = await up('rightsStatus=owned&title=Ảnh khác', 'khac.png', 'c');
    ids.banned = await up('rightsStatus=restricted&title=Nền cấm dùng', 'cam.png', 'd');
    ids.text = (
      await http
        .post(`${C}/assets`)
        .set(as())
        .send({ title: 'Ghi chú', kind: 'text', body: 'Nội dung' })
        .expect(201)
    ).body.id;
    Object.assign(OLD, await device('AI-CU', OLD_CAPS));
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('accepts the step only after the background is removed, with a usable background', async () => {
    const refused = async (steps: object[], status = 400) =>
      (await http.post(P()).set(as()).send({ steps }).expect(status)).body.error;
    // Without removing the background first, with a plain colour too, or sized out of range.
    await refused([{ skill: 'img.scene', params: { assetId: ids.table } }]);
    await refused([
      { skill: 'img.remove_bg' },
      { skill: 'img.background' },
      { skill: 'img.scene', params: { assetId: ids.table } },
    ]);
    await refused(scene(ids.table, { sizePct: 5 }));
    await refused(scene(ids.table, { position: 'left' }));
    await refused([{ skill: 'img.remove_bg' }, { skill: 'img.scene', params: {} }]);
    // The background is another image of this company's library that may be used.
    expect((await refused(scene(ids.photo))).code).toBe('EDIT_SCENE_INVALID');
    expect((await refused(scene(ids.banned))).code).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect((await refused(scene(ids.text))).code).toBe('MEDIA_NOT_IMAGE');
    await refused(scene('00000000-0000-4000-8000-000000000000'), 404);
    const [n] = await db`SELECT count(*)::int AS n FROM content.edit_plans`;
    expect(n!.n).toBe(0);
  });

  it('refuses the plan for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(P())
      .set(as())
      .send({ steps: scene(ids.table), targetDeviceId: OLD.id })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('đặt sản phẩm lên ảnh nền');
  });

  it('keeps the plan with its defaults and gives the job only to a Worker that knows the skill', async () => {
    const plan = (
      await http
        .post(P())
        .set(as())
        .send({ steps: scene(ids.table), format: 'jpeg', title: 'Túi trên bàn gỗ' })
        .expect(201)
    ).body;
    ids.plan = plan.id;
    ids.previewJob = plan.previewJob.id;
    expect(plan).toMatchObject({ title: 'Túi trên bàn gỗ', status: 'previewing', format: 'jpeg' });
    expect(plan.steps[1]).toEqual({
      skill: 'img.scene',
      params: { assetId: ids.table, sizePct: 70, position: 'bottom', shadow: true },
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.edit_plan.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata.skills).toEqual(['img.remove_bg', 'img.scene']);

    // A Worker with Media AI from before this sprint is not given it; it still gets plain plans.
    expect(await claim(OLD.key, OLD_CAPS)).toBeNull();
    const plain = (await http.post(P()).set(as()).send({ recipe: 'transparent_png' }).expect(201))
      .body;
    expect((await claim(OLD.key, OLD_CAPS)).id).toBe(plain.previewJob.id);

    Object.assign(NEW, await device('AI-MOI', NEW_CAPS));
    const job = await claim(NEW.key, NEW_CAPS);
    expect(job).toMatchObject({
      id: ids.previewJob,
      kind: 'media.ai.image',
      input: { planId: ids.plan, assetId: ids.photo, preview: true },
    });
    expect(job.input.steps[1].params.assetId).toBe(ids.table);
  });

  it('lets the Worker read the source and the background of its job, and nothing else', async () => {
    const file = (assetId: string, key = NEW.key) =>
      http.get(`/api/v1/agent/jobs/${ids.previewJob}/files/${assetId}`).set(agent(key));
    await file(ids.photo).expect(200);
    const bg = await file(ids.table).expect(200);
    expect(Buffer.compare(bg.body as Buffer, png('b'))).toBe(0);
    await file(ids.other).expect(404);
    await file(ids.banned).expect(404);
    await file(ids.table, OLD.key).expect(403);
  });

  it('checks the background again before the full edit', async () => {
    await upload(
      `/api/v1/agent/jobs/${ids.previewJob}/edit-result?stage=preview`,
      'preview.png',
      png('preview'),
      agent(NEW.key),
    ).expect(201);
    await http
      .post(`/api/v1/agent/jobs/${ids.previewJob}/finish`)
      .set(agent(NEW.key))
      .send({ status: 'completed', result: {} })
      .expect(200);
    // The background is marked not to be used after the preview was made.
    await http
      .patch(`${C}/assets/${ids.table}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    const approve = () => http.post(`${C}/edit-plans/${ids.plan}/approve`).set(as()).send({});
    expect((await approve().expect(400)).body.error.code).toBe('MEDIA_RIGHTS_RESTRICTED');
    await http
      .patch(`${C}/assets/${ids.table}`)
      .set(as())
      .send({ rightsStatus: 'owned' })
      .expect(200);
    const approved = (await approve().expect(200)).body;
    expect(approved.status).toBe('approved');
    const job = await claim(NEW.key, NEW_CAPS);
    expect(job).toMatchObject({ id: approved.job.id, input: { preview: false } });
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.table}`)
      .set(agent(NEW.key))
      .expect(200);
  });
});
