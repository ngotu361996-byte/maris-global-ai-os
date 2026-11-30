import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 58 (Media AI, skill vid.analyze): a worker splits a video into scenes and sends one sheet
 * with a picture of each; MARIS shows the scenes with the sheet, which is an image item in draft.
 */
const OWNER = {
  email: 'owner58@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Chia cảnh',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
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
const VIDEO_CAPS = ['diagnostics', 'media.video'];
const RESULT = {
  durationSec: 12,
  scenes: [
    { start: 0, end: 4 },
    { start: 4, end: 9.04 },
    { start: 9.04, end: 12 },
  ],
  sheet: { cols: 3, rows: 1, cellW: 320, cellH: 180 },
};

describe('Sprint 58 (e2e): a worker splits a video into scenes', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { video: '', other: '', photo: '', job: '', sheet: '' };
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const A = (id = ids.video) => `${C}/assets/${id}/analyze`;
  const said = new Map<string, string[]>();
  const claim = async (k: string, capabilities: string[] | null | undefined = said.get(k)) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(k))
        .send(capabilities ? { capabilities } : {})
        .expect(200)
    ).body.job;
  const finish = (k: string, id: string, body: object) =>
    http.post(`/api/v1/agent/jobs/${id}/finish`).set(agent(k)).send(body).expect(200);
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
  async function device(name: string, caps: string[]) {
    const c = (
      await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)
    ).body;
    const key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: name } })
        .expect(200)
    ).body.token as string;
    await http.post('/api/v1/agent/heartbeat').set(agent(key)).send(beat(caps)).expect(200);
    said.set(key, caps);
    return { id: c.device.id as string, key };
  }
  let old = { id: '', key: '' };
  let worker = { id: '', key: '' };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.video = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video ba cảnh`, 'ba.mp4', mp4('a'))
    ).body.id;
    ids.other = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video khác`, 'khac.mp4', mp4('b'))
    ).body.id;
    ids.photo = (await upload(`${C}/assets/upload?rightsStatus=owned`, 'anh.png', PNG)).body.id;
    old = await device('VIDEO-01', VIDEO_CAPS);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('analyses only a usable video of this company, for a signed-in person', async () => {
    const r = await http.post(A(ids.photo)).set(as()).send({}).expect(400);
    expect(r.body.error.code).toBe('MEDIA_NOT_VIDEO');
    await http.post(A()).set(as()).send({ scenes: 100 }).expect(400);
    await http.post(A()).send({}).expect(401);
    await http.post(A('00000000-0000-4000-8000-000000000000')).set(as()).send({}).expect(404);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
    expect((await http.get(A()).set(as()).expect(200)).body).toEqual({
      analysis: null,
      workers: [],
    });
  });

  it('gives the analysis to a worker that can analyse, with the one video and nothing else', async () => {
    const queued = (await http.post(A()).set(as()).send({}).expect(202)).body;
    ids.job = queued.id;
    expect(queued).toMatchObject({
      status: 'queued',
      scenes: null,
      sheet: null,
      durationSec: null,
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.analysis.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toEqual({ jobId: queued.id });

    // A worker that does not list the kind does not take it.
    expect(await claim(old.key)).toBeNull();
    worker = await device('VIDEO-02', [...VIDEO_CAPS, 'media.analyze']);
    expect((await http.get(A()).set(as()).expect(200)).body.workers).toEqual([
      { id: worker.id, name: 'VIDEO-02', online: true },
    ]);
    // Nor does an older copy of the worker on that machine, which says nothing with its claim.
    expect(await claim(worker.key, null)).toBeNull();
    const job = await claim(worker.key);
    expect(job).toMatchObject({ id: queued.id, kind: 'media.analyze' });
    expect(job.input).toEqual({ assetId: ids.video });
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.video}`)
      .set(agent(worker.key))
      .expect(200);
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.other}`)
      .set(agent(worker.key))
      .expect(404);
    expect((await http.get(A()).set(as()).expect(200)).body.analysis).toMatchObject({
      status: 'running',
      deviceName: 'VIDEO-02',
      scenes: null,
    });
  });

  it('keeps the sheet of pictures once, as an image item in draft traced to the video', async () => {
    const out = (preset: string, name: string, data: Buffer) =>
      upload(
        `/api/v1/agent/jobs/${ids.job}/outputs?preset=${preset}`,
        name,
        data,
        agent(worker.key),
      );
    expect((await out('cover', 'c.png', PNG).expect(400)).body.error.code).toBe(
      'MEDIA_PRESET_NOT_IN_JOB',
    );
    expect((await out('scenes', 's.mp4', mp4('c')).expect(415)).body.error.code).toBe(
      'MEDIA_OUTPUT_NOT_IMAGE',
    );
    await upload(
      `/api/v1/agent/jobs/${ids.job}/outputs?preset=scenes`,
      's.png',
      PNG,
      agent(old.key),
    ).expect(403);
    const saved = (await out('scenes', 'scenes.png', PNG).expect(201)).body;
    expect(saved.duplicate).toBe(false);
    ids.sheet = saved.itemId;
    expect((await out('scenes', 'scenes.png', PNG).expect(201)).body).toEqual({
      itemId: saved.itemId,
      duplicate: true,
    });
    const item = (await http.get(`${C}/items/${saved.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({
      title: 'Video ba cảnh · Bảng cảnh',
      kind: 'image',
      status: 'draft',
      tags: ['media-worker', 'scenes'],
    });
    const [output] = await db`
      SELECT preset FROM content.media_outputs WHERE job_id = ${ids.job}`;
    expect(output!.preset).toBe('scenes');
    // Until the worker finishes, the scenes are not shown.
    expect((await http.get(A()).set(as()).expect(200)).body.analysis.sheet).toBeNull();
  });

  it('shows the scenes with the sheet once the worker is done', async () => {
    await finish(worker.key, ids.job, { status: 'completed', result: RESULT });
    const { analysis } = (await http.get(A()).set(as()).expect(200)).body;
    expect(analysis).toMatchObject({
      id: ids.job,
      status: 'completed',
      durationSec: 12,
      scenes: RESULT.scenes,
      sheet: { itemId: ids.sheet, cols: 3, rows: 1, cellW: 320, cellH: 180 },
      errorMessage: null,
    });
    // The other video has no analysis of its own.
    expect((await http.get(A(ids.other)).set(as()).expect(200)).body.analysis).toBeNull();
  });

  it('says so when a worker returns something that is not a list of scenes', async () => {
    const queued = (await http.post(A(ids.other)).set(as()).send({}).expect(202)).body;
    expect((await claim(worker.key)).id).toBe(queued.id);
    await finish(worker.key, queued.id, {
      status: 'completed',
      result: { ...RESULT, sheet: { ...RESULT.sheet, cols: 1 } },
    });
    const got = (await http.get(A(ids.other)).set(as()).expect(200)).body.analysis;
    expect(got).toMatchObject({
      status: 'completed',
      scenes: null,
      sheet: null,
      errorMessage: 'Worker trả kết quả không đọc được',
    });
  });

  it('does not take a sheet of scenes for a video job', async () => {
    const job = (
      await http
        .post(`${C}/assets/${ids.video}/process-video`)
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    expect((await claim(old.key)).id).toBe(job.id);
    expect(
      (
        await upload(
          `/api/v1/agent/jobs/${job.id}/outputs?preset=scenes`,
          's.png',
          PNG,
          agent(old.key),
        ).expect(400)
      ).body.error.code,
    ).toBe('MEDIA_PRESET_NOT_IN_JOB');
    await finish(old.key, job.id, {
      status: 'failed',
      errorCode: 'MEDIA_FAILED',
      errorMessage: 'Thử nghiệm',
    });
  });
});
