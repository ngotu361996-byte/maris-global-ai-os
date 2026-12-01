import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 71 (Media AI, Sprint D): several edit plans from one (skill img.market_variants). The
 * same steps are planned once per platform size, the size set just before the advertising layout
 * so its texts are drawn at each size. Each is a plan of its own; all are made or none is.
 */
const OWNER = {
  email: 'owner71@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Biến Thể',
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

describe('Sprint 71 (e2e): the same edit plan once per platform size', () => {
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
  const ids = { photo: '', logo: '', banned: '' };
  const OLD = { id: '', key: '' };
  const V = () => `${C}/assets/${ids.photo}/edit-plans/variants`;
  const layout = (more: object = {}) => ({
    skill: 'img.layout',
    params: { headline: 'Nước mắm Phú Quốc', price: '189.000đ', ...more },
  });
  const count = async () =>
    (await db`SELECT count(*)::int AS n FROM content.edit_plans`)[0]!.n as number;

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
    ids.banned = await up('rightsStatus=restricted&title=Logo cấm dùng', 'cam.png', 'd');
    Object.assign(OLD, await device('AI-CU', OLD_CAPS));
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses a request that cannot give one plan per size', async () => {
    const refused = async (body: object, status = 400) =>
      (await http.post(V()).set(as()).send(body).expect(status)).body.error;
    const steps = [layout()];
    // One size is an ordinary plan; too many, the same twice, the original size, an unknown one.
    await refused({ steps, presets: ['story'] });
    await refused({ steps, presets: ['story', 'story'] });
    await refused({ steps, presets: ['story', 'original'] });
    await refused({ steps, presets: ['story', 'poster'] });
    await refused({
      steps,
      presets: ['story', 'feed_square', 'feed_portrait', 'landscape', 'thumbnail', 'story'],
    });
    // The steps give no size of their own, and are valid steps.
    await refused({
      steps: [{ skill: 'img.resize_platform', params: { preset: 'story' } }, layout()],
      presets: ['story', 'feed_square'],
    });
    await refused({ steps: [layout({ headline: '' })], presets: ['story', 'feed_square'] });
    await refused({ steps, presets: ['story', 'feed_square'], fit: 'stretch' });
    // One bad logo, or a chosen machine that is too old, and no plan at all is made.
    expect(
      (
        await refused({
          steps: [layout({ logoAssetId: ids.banned })],
          presets: ['story', 'feed_square'],
        })
      ).code,
    ).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(
      (await refused({ steps, presets: ['story', 'feed_square'], targetDeviceId: OLD.id }, 409))
        .code,
    ).toBe('MEDIA_WORKER_OUTDATED');
    await http
      .post(`${C}/assets/00000000-0000-4000-8000-000000000000/edit-plans/variants`)
      .set(as())
      .send({ steps, presets: ['story', 'feed_square'] })
      .expect(404);
    expect(await count()).toBe(0);
  });

  it('makes one plan per size, the size set before the layout', async () => {
    const r = (
      await http
        .post(V())
        .set(as())
        .send({
          title: 'Quảng cáo nước mắm',
          steps: [layout({ logoAssetId: ids.logo })],
          presets: ['feed_square', 'story', 'landscape'],
        })
        .expect(201)
    ).body;
    expect(r.plans).toHaveLength(3);
    expect(r.plans.map((p: { title: string }) => p.title)).toEqual([
      'Quảng cáo nước mắm · Vuông 1:1',
      'Quảng cáo nước mắm · Dọc 9:16',
      'Quảng cáo nước mắm · Ngang 16:9',
    ]);
    for (const [i, preset] of ['feed_square', 'story', 'landscape'].entries()) {
      const p = r.plans[i];
      expect(p).toMatchObject({ status: 'previewing', format: 'jpeg', assetId: ids.photo });
      expect(p.steps).toHaveLength(2);
      expect(p.steps[0]).toEqual({
        skill: 'img.resize_platform',
        params: { preset, fit: 'cover', background: '#ffffff' },
      });
      expect(p.steps[1].skill).toBe('img.layout');
      expect(p.steps[1].params).toMatchObject({
        headline: 'Nước mắm Phú Quốc',
        logoAssetId: ids.logo,
      });
      expect(p.previewJob.status).toBe('queued');
    }
    expect(new Set(r.plans.map((p: { previewJob: { id: string } }) => p.previewJob.id)).size).toBe(
      3,
    );
    const audits = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.edit_plan.created' AND tenant_id = ${tenantId} ORDER BY created_at, id`;
    expect(audits.map((a) => a.metadata.preset).sort()).toEqual([
      'feed_square',
      'landscape',
      'story',
    ]);
    expect(audits.every((a) => a.metadata.variantOf === 3)).toBe(true);
    const listed = (await http.get(`${C}/assets/${ids.photo}/edit-plans`).set(as()).expect(200))
      .body;
    expect(listed.plans).toHaveLength(3);
  });

  it('puts the size last when the steps have no layout, and keeps the asked format', async () => {
    const r = (
      await http
        .post(V())
        .set(as())
        .send({
          steps: [
            { skill: 'img.remove_bg' },
            { skill: 'img.background', params: { color: '#f5f5f5' } },
          ],
          presets: ['feed_portrait', 'thumbnail'],
          fit: 'contain',
          background: '#f5f5f5',
          format: 'webp',
        })
        .expect(201)
    ).body;
    expect(r.plans.map((p: { title: string }) => p.title)).toEqual([
      'Tách nền → Nền màu · Dọc 4:5',
      'Tách nền → Nền màu · Thumbnail',
    ]);
    expect(r.plans[1].format).toBe('webp');
    expect(r.plans[1].steps.map((s: { skill: string }) => s.skill)).toEqual([
      'img.remove_bg',
      'img.background',
      'img.resize_platform',
    ]);
    expect(r.plans[1].steps[2].params).toEqual({
      preset: 'thumbnail',
      fit: 'contain',
      background: '#f5f5f5',
    });
    // Plans without the layout go to a Worker from before it; those with it wait for a newer one.
    expect((await claim(OLD.key, OLD_CAPS)).id).toBe(r.plans[0].previewJob.id);
    expect(await count()).toBe(5);
  });

  it('needs the right to manage content', async () => {
    await http
      .post(V())
      .send({ steps: [layout()], presets: ['story', 'feed_square'] })
      .expect(401);
  });
});
