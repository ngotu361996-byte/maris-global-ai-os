import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 57 (Media AI): a video job may take out the silent stretches of the video. Only a Worker
 * that knows how gets such a job; a voice laid over the video does not go with it.
 */
const OWNER = {
  email: 'owner57@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Cắt Lặng',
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
const NEW = [...OLD, 'media.video.subtitles', 'media.video.covers', 'media.video.silence_cut'];

describe('Sprint 57 (e2e): cutting the silence out of a video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let oldId = '';
  let oldKey = '';
  let newKey = '';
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
    expect(claimed.input).not.toHaveProperty('cutSilence');
    await fail(oldKey, job.id);
  });

  it('does not cut silence under a voice laid over the video', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({
        presets: ['story'],
        cutSilence: true,
        voiceItemId: '00000000-0000-4000-8000-000000000001',
      })
      .expect(400);
    expect(JSON.stringify(r.body)).toContain('Không cắt khoảng lặng khi lồng giọng đọc');
    await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], cutSilence: 'yes' })
      .expect(400);
  });

  it('refuses the job for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], cutSilence: true, targetDeviceId: oldId })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('cắt khoảng lặng');
  });

  it('keeps the job for a Worker that can cut silence, and says what it waits for', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], cutSilence: true })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('cắt khoảng lặng');
    expect(await claim(oldKey)).toBeNull();
    expect(await claim(oldKey, NEW)).toBeNull();

    ({ key: newKey } = await pair('MAY-MOI', NEW));
    expect((await listed(job.id)).waitingNote).toBeNull();
    // An older copy of the worker under the same device key does not get it.
    expect(await claim(newKey, OLD)).toBeNull();
    const claimed = await claim(newKey, NEW);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input.cutSilence).toBe(true);
    await fail(newKey, job.id);
  });
});
