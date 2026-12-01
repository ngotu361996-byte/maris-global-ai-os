import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 70 (Media AI, Sprint D): an edit plan may end by drawing the texts of an advert on the
 * picture from a template (skill img.layout): headline, second line, price, call to action and a
 * logo of the library. The texts are typed by a person; the logo is checked like the source, the
 * Worker may read it, and only a Worker that knows the skill gets the job.
 */
const OWNER = {
  email: 'owner70@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Quảng Cáo',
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
const OLD_CAPS = ['diagnostics', 'media.image', 'media.ai.image', 'media.ai.image.scene'];
const NEW_CAPS = [...OLD_CAPS, 'media.ai.image.layout'];

describe('Sprint 70 (e2e): an edit plan draws the texts of an advert from a template', () => {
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
  const ids = { photo: '', logo: '', other: '', banned: '', text: '', plan: '', previewJob: '' };
  const OLD = { id: '', key: '' };
  const NEW = { id: '', key: '' };
  const P = () => `${C}/assets/${ids.photo}/edit-plans`;
  const layout = (more: object = {}) => ({
    skill: 'img.layout',
    params: { headline: 'Nước mắm Phú Quốc', ...more },
  });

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
    ids.photo = await up('rightsStatus=owned&title=Chai nước mắm', 'chai.png', 'a');
    ids.logo = await up('rightsStatus=owned&title=Logo cửa hàng', 'logo.png', 'b');
    ids.other = await up('rightsStatus=owned&title=Ảnh khác', 'khac.png', 'c');
    ids.banned = await up('rightsStatus=restricted&title=Logo cấm dùng', 'cam.png', 'd');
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

  it('accepts the layout only as the last step, with a headline and a usable logo', async () => {
    const refused = async (steps: object[], status = 400) =>
      (await http.post(P()).set(as()).send({ steps }).expect(status)).body.error;
    // No headline, texts too long, an unknown template, a colour that is not one.
    await refused([{ skill: 'img.layout', params: {} }]);
    await refused([layout({ headline: '   ' })]);
    await refused([layout({ headline: 'a'.repeat(81) })]);
    await refused([layout({ price: '1'.repeat(31) })]);
    await refused([layout({ template: 'diagonal' })]);
    await refused([layout({ accent: 'red' })]);
    // Texts are drawn at the final size: nothing comes after the layout.
    await refused([layout(), { skill: 'img.resize_platform', params: { preset: 'feed_square' } }]);
    await refused([layout(), { skill: 'img.remove_bg' }]);
    await refused([
      { skill: 'img.resize_platform', params: { preset: 'feed_square' } },
      { skill: 'img.remove_bg' },
      layout(),
    ]);
    // The logo is another image of this company's library that may be used.
    expect((await refused([layout({ logoAssetId: ids.photo })])).code).toBe('EDIT_LAYOUT_INVALID');
    expect((await refused([layout({ logoAssetId: ids.banned })])).code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    expect((await refused([layout({ logoAssetId: ids.text })])).code).toBe('MEDIA_NOT_IMAGE');
    await refused([layout({ logoAssetId: '00000000-0000-4000-8000-000000000000' })], 404);
    const [n] = await db`SELECT count(*)::int AS n FROM content.edit_plans`;
    expect(n!.n).toBe(0);
  });

  it('refuses the plan for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(P())
      .set(as())
      .send({ steps: [layout()], targetDeviceId: OLD.id })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('đặt chữ quảng cáo lên ảnh');
  });

  it('keeps the texts as typed and gives the job only to a Worker that knows the skill', async () => {
    const plan = (
      await http
        .post(P())
        .set(as())
        .send({
          format: 'jpeg',
          title: 'Quảng cáo nước mắm',
          steps: [
            { skill: 'img.resize_platform', params: { preset: 'feed_portrait', fit: 'cover' } },
            layout({
              headline: '  Nước mắm   <Phú Quốc> & bạn  ',
              price: '189.000đ',
              cta: 'Mua ngay',
              logoAssetId: ids.logo,
            }),
          ],
        })
        .expect(201)
    ).body;
    ids.plan = plan.id;
    ids.previewJob = plan.previewJob.id;
    expect(plan).toMatchObject({ title: 'Quảng cáo nước mắm', status: 'previewing' });
    // Spaces are tidied; nothing else of the text is changed.
    expect(plan.steps[1]).toEqual({
      skill: 'img.layout',
      params: {
        template: 'band_bottom',
        headline: 'Nước mắm <Phú Quốc> & bạn',
        sub: '',
        price: '189.000đ',
        cta: 'Mua ngay',
        color: '#111827',
        accent: '#f59e0b',
        logoAssetId: ids.logo,
      },
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.edit_plan.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata.skills).toEqual(['img.resize_platform', 'img.layout']);

    // A Worker from before this sprint is not given it; it still gets plain plans.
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
    expect(job.input.steps[1].params.logoAssetId).toBe(ids.logo);
  });

  it('lets the Worker read the source and the logo of its job, and nothing else', async () => {
    const file = (assetId: string, key = NEW.key) =>
      http.get(`/api/v1/agent/jobs/${ids.previewJob}/files/${assetId}`).set(agent(key));
    await file(ids.photo).expect(200);
    const logo = await file(ids.logo).expect(200);
    expect(Buffer.compare(logo.body as Buffer, png('b'))).toBe(0);
    await file(ids.other).expect(404);
    await file(ids.banned).expect(404);
    await file(ids.logo, OLD.key).expect(403);
  });

  it('checks the logo again before the full edit', async () => {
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
    // The logo is marked not to be used after the preview was made.
    await http
      .patch(`${C}/assets/${ids.logo}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    const approve = () => http.post(`${C}/edit-plans/${ids.plan}/approve`).set(as()).send({});
    expect((await approve().expect(400)).body.error.code).toBe('MEDIA_RIGHTS_RESTRICTED');
    await http
      .patch(`${C}/assets/${ids.logo}`)
      .set(as())
      .send({ rightsStatus: 'owned' })
      .expect(200);
    const approved = (await approve().expect(200)).body;
    expect(approved.status).toBe('approved');
    const job = await claim(NEW.key, NEW_CAPS);
    expect(job).toMatchObject({ id: approved.job.id, input: { preview: false } });
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.logo}`)
      .set(agent(NEW.key))
      .expect(200);
  });
});
