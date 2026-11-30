import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * After Sprint 54 (Media AI): a Worker says which newer parts of a video job it understands. A Worker
 * installed before a part existed gets only jobs that do not use it, without the fields it would
 * refuse; a job that waits for an updated Worker says so.
 */
const OWNER = {
  email: 'owner54w@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Hai Worker',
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
const NEW = [...OLD, 'media.video.subtitles', 'media.video.covers'];

describe('Sprint 54 (e2e), Worker features: a video job goes only to a Worker that understands it', () => {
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
  const band = { x: 0, y: 78, w: 100, h: 16 };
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

  it('keeps the features a Worker lists, and nothing it made up', async () => {
    await http
      .post('/api/v1/agent/heartbeat')
      .set(agent(oldKey))
      .send(beat([...NEW, 'media.video.magic']))
      .expect(200);
    const [row] = await db`SELECT capabilities FROM infra.devices WHERE id = ${oldId}`;
    expect(row!.capabilities).toEqual(NEW);
    await http.post('/api/v1/agent/heartbeat').set(agent(oldKey)).send(beat(OLD)).expect(200);
  });

  it('gives an older Worker a plain job without the fields it would refuse', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    expect(job.waitingNote).toBeNull();
    const claimed = await claim(oldKey);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).not.toHaveProperty('covers');
    expect(claimed.input).not.toHaveProperty('subtitleId');
    expect(claimed.input).not.toHaveProperty('subtitleStyle');
    expect(claimed.input.presets).toEqual(['story']);
    await fail(oldKey, job.id);
  });

  it('refuses a job for a chosen machine whose Worker is too old, naming the machine', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], covers: [band], targetDeviceId: oldId })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('MAY-CU');
    await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], targetDeviceId: oldId })
      .expect(202);
    await fail(oldKey, (await claim(oldKey)).id);
  });

  it('keeps a job that covers areas for an updated Worker, and says what it waits for', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], covers: [band] })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('Worker cần cập nhật');
    expect((await listed(job.id)).waitingNote).toContain('che chữ cũ');
    expect(await claim(oldKey)).toBeNull();

    ({ key: newKey } = await pair('MAY-MOI', NEW));
    expect((await listed(job.id)).waitingNote).toBeNull();
    expect(await claim(oldKey)).toBeNull();
    // An older copy of the worker running beside the updated one, under the same device key,
    // says nothing with its claim: it does not get the job the updated copy made the device fit for.
    expect(await claim(newKey)).toBeNull();
    expect(await claim(newKey, OLD)).toBeNull();
    // Nor does a claim get more than the device may do.
    expect(await claim(oldKey, NEW)).toBeNull();
    const claimed = await claim(newKey, NEW);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input.covers).toEqual([{ ...band, mode: 'blur', color: '#000000' }]);
    await fail(newKey, job.id);
  });

  it('gives the older copy plain work only, without the newer fields', async () => {
    const job = (await http.post(V()).set(as()).send({ presets: ['story'] }).expect(202)).body;
    // Kinds added since workers say what they can do are not for it either.
    await http
      .post('/api/v1/agent/heartbeat')
      .set(agent(newKey))
      .send(beat([...NEW, 'media.find_text']))
      .expect(200);
    await http.post(`${C}/assets/${video}/find-text`).set(as()).send({}).expect(202);
    const claimed = await claim(newKey);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).not.toHaveProperty('covers');
    expect(claimed.input).not.toHaveProperty('subtitleStyle');
    await fail(newKey, job.id);
    expect(await claim(newKey)).toBeNull();
    expect((await claim(newKey, [...NEW, 'media.find_text'])).kind).toBe('media.find_text');
  });
});
