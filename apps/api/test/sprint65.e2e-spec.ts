import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { jobFeatures, processVideoSchema, VIDEO_COLORS } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 65 (Media AI, skill vid.stabilize_color): a video job may steady a shaky picture and give
 * its colours a look. Each is its own Worker feature: steadying needs an FFmpeg built with
 * vid.stab, so a Worker may know colours and not steadying.
 */
const OWNER = {
  email: 'owner65@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Chống Rung',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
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
const OLD = ['diagnostics', 'media.video'];
/** A Worker of this sprint whose FFmpeg has no vid.stab: colours, no steadying. */
const COLOR = [...OLD, 'media.video.color'];
const FULL = [...COLOR, 'media.video.stabilize'];

describe('Sprint 65 (e2e): steadying a video and changing its colours', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let oldId = '';
  let oldKey = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const V = () => `${C}/assets/${video}/process-video`;
  /** A worker says what it can do with each claim; one from before that says nothing. */
  const claim = async (k: string, capabilities?: string[]) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(k))
        .send(capabilities ? { capabilities } : {})
        .expect(200)
    ).body.job;
  const fail = (k: string, id: string) =>
    http
      .post(`/api/v1/agent/jobs/${id}/finish`)
      .set(agent(k))
      .send({ status: 'failed', errorCode: 'MEDIA_FAILED', errorMessage: 'Thử nghiệm' })
      .expect(200);
  const listed = async (id: string) =>
    (await http.get(`${C}/assets/${video}/media-jobs`).set(as()).expect(200)).body.jobs.find(
      (j: { id: string }) => j.id === id,
    );

  const pair = async (name: string, capabilities: string[]) => {
    const c = (
      await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)
    ).body;
    const key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: name } })
        .expect(200)
    ).body.token as string;
    await http.post('/api/v1/agent/heartbeat').set(agent(key)).send(beat(capabilities)).expect(200);
    return { id: c.device.id as string, key };
  };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video hai máy`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('hai.mp4'))
        .send(mp4('a'))
        .expect(201)
    ).body.id;
    ({ id: oldId, key: oldKey } = await pair('MAY-CU', OLD));
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('asks for neither unless told, and knows only the listed looks', () => {
    const plain = processVideoSchema.parse({ presets: ['story'] });
    expect(plain).toMatchObject({ stabilize: false, color: 'none' });
    for (const color of VIDEO_COLORS)
      expect(processVideoSchema.safeParse({ presets: ['story'], color }).success).toBe(true);
    expect(processVideoSchema.safeParse({ presets: ['story'], color: 'sepia' }).success).toBe(
      false,
    );
    expect(jobFeatures('media.video', plain)).toEqual([]);
    expect(jobFeatures('media.video', { ...plain, stabilize: true, color: 'warm' })).toEqual([
      'media.video.stabilize',
      'media.video.color',
    ]);
  });

  it('gives an older Worker a plain job without the new fields', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    const claimed = await claim(oldKey);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).not.toHaveProperty('stabilize');
    expect(claimed.input).not.toHaveProperty('color');
    await fail(oldKey, job.id);
  });

  it('refuses values it does not know', async () => {
    for (const extra of [{ stabilize: 'yes' }, { color: 'sepia' }, { color: null }])
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], ...extra })
        .expect(400);
  });

  it('refuses the job for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], color: 'vivid', targetDeviceId: oldId })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('chỉnh màu video');
  });

  it('gives colours to a Worker that knows them, and steadying only to one whose FFmpeg can', async () => {
    const tinted = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], color: 'warm' })
        .expect(202)
    ).body;
    expect(tinted.waitingNote).toContain('chỉnh màu video');
    expect(await claim(oldKey)).toBeNull();
    const color = await pair('MAY-MAU', COLOR);
    expect((await listed(tinted.id)).waitingNote).toBeNull();
    const first = await claim(color.key, COLOR);
    expect(first.id).toBe(tinted.id);
    expect(first.input).toMatchObject({ color: 'warm' });
    // It is not told of steadying, which it cannot do.
    expect(first.input).not.toHaveProperty('stabilize');
    await fail(color.key, tinted.id);

    const steadied = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], stabilize: true, color: 'vivid' })
        .expect(202)
    ).body;
    expect(steadied.waitingNote).toContain(
      'chống rung cho video (cần FFmpeg bản đầy đủ, có vid.stab)',
    );
    expect(await claim(color.key, COLOR)).toBeNull();
    const full = await pair('MAY-DU', FULL);
    expect((await listed(steadied.id)).waitingNote).toBeNull();
    const second = await claim(full.key, FULL);
    expect(second.id).toBe(steadied.id);
    expect(second.input).toMatchObject({ stabilize: true, color: 'vivid' });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ stabilize: true, color: 'vivid' });
    await fail(full.key, steadied.id);
  });
});
