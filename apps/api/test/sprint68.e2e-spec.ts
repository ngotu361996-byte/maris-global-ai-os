import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { jobFeatures, jobInputFor, processVideoSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 68 (Media AI, skill vid.smart_reframe): when a video is cropped to fill a frame of
 * another shape, the frame may follow the subject instead of staying in the middle. The Worker
 * finds the subject with FFmpeg alone; it is one more Worker feature.
 */
const OWNER = {
  email: 'owner68@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Đổi Khung',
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
const NEW = [...OLD, 'media.video.color', 'media.video.reframe'];

describe('Sprint 68 (e2e): the frame of a cropped video follows the subject', () => {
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
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video ngang`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('ngang.mp4'))
        .send(mp4('a'))
        .expect(201)
    ).body.id;
    ({ id: oldId, key: oldKey } = await pair('MAY-CU', OLD));
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('keeps the frame in the middle unless told, and is its own Worker feature', () => {
    const plain = processVideoSchema.parse({ presets: ['story'] });
    expect(plain.reframe).toBe(false);
    expect(jobFeatures('media.video', plain)).toEqual([]);
    const asked = { ...plain, reframe: true };
    expect(jobFeatures('media.video', asked)).toEqual(['media.video.reframe']);
    expect(jobInputFor('media.video', plain, OLD)).not.toHaveProperty('reframe');
    expect(jobInputFor('media.video', asked, NEW)).toMatchObject({ reframe: true });
  });

  it('refuses it where the frame has nowhere to move, and values it does not know', async () => {
    const refused = async (body: object) =>
      (await http.post(V()).set(as()).send(body).expect(400)).body.error;
    await refused({ presets: ['story'], reframe: 'yes' });
    // The whole picture is kept, or the frame keeps the shape of the video.
    for (const body of [
      { presets: ['story'], fit: 'contain', reframe: true },
      { presets: ['original'], reframe: true },
    ]) {
      const e = await refused(body);
      expect(e.code).toBe('MEDIA_REFRAME_INVALID');
      expect(e.message).toContain('cắt cho vừa');
    }
    // Subtitles laid on a covered area are placed for a frame that stays in the middle.
    const e = await refused({
      presets: ['story'],
      reframe: true,
      subtitleId: '00000000-0000-4000-8000-000000000001',
      subtitleStyle: { position: 'cover' },
      covers: [{ mode: 'color', color: '#000000', x: 10, y: 80, w: 80, h: 10 }],
    });
    expect(e.code).toBe('MEDIA_REFRAME_INVALID');
    expect(e.message).toContain('phụ đề');
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('gives an older Worker a plain job without the new field', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    const claimed = await claim(oldKey);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).not.toHaveProperty('reframe');
    await fail(oldKey, job.id);
  });

  it('refuses the job for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], reframe: true, targetDeviceId: oldId })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('cho khung hình bám theo chủ thể');
  });

  it('waits for a Worker that knows how, hands it the job, and says so on the result', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story', 'original'], reframe: true })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('cho khung hình bám theo chủ thể');
    expect(await claim(oldKey)).toBeNull();
    const fresh = await pair('MAY-MOI', NEW);
    expect((await listed(job.id)).waitingNote).toBeNull();
    const claimed = await claim(fresh.key, NEW);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).toMatchObject({ reframe: true, fit: 'cover' });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ reframe: true });

    // The video it sends back is a new item whose first version says how it was made.
    const saved = (
      await http
        .post(`/api/v1/agent/jobs/${job.id}/outputs?preset=story`)
        .set(agent(fresh.key))
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('story.mp4'))
        .send(mp4('out'))
        .expect(201)
    ).body;
    const [version] = await db`
      SELECT note FROM content.item_versions WHERE item_id = ${saved.itemId}`;
    expect(version!.note).toContain('khung hình bám theo chủ thể');
    await fail(fresh.key, job.id);
  });
});
