import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 55 (Media AI): a worker finds the text printed in a video (old subtitles, a watermark) and
 * MARIS offers the areas as areas to cover; a video job can print its subtitles on the covered area.
 */
const OWNER = {
  email: 'owner55@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Tìm chữ',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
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
const VIDEO_CAPS = ['diagnostics', 'media.video', 'media.video.subtitles', 'media.video.covers'];

describe('Sprint 55 (e2e): a worker finds printed text, and subtitles go on the covered area', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { video: '', other: '', photo: '', job: '' };
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const F = (id = ids.video) => `${C}/assets/${id}/find-text`;
  /** What each simulated worker says it can do, sent with its claims as a real worker does. */
  const said = new Map<string, string[]>();
  const claim = async (k: string) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(k))
        .send({ capabilities: said.get(k) })
        .expect(200)
    ).body.job;
  const finish = (k: string, id: string, body: object) =>
    http.post(`/api/v1/agent/jobs/${id}/finish`).set(agent(k)).send(body).expect(200);
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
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
  let plain = { id: '', key: '' };
  let finder = { id: '', key: '' };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.video = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video có chữ`, 'chu.mp4', mp4('a'))
    ).body.id;
    ids.other = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video khác`, 'khac.mp4', mp4('b'))
    ).body.id;
    ids.photo = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned`,
        'anh.png',
        Buffer.from(PNG_HEX, 'hex'),
      )
    ).body.id;
    plain = await device('VIDEO-01', VIDEO_CAPS);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('searches only a usable video of this company, for a signed-in person', async () => {
    const r = await http.post(F(ids.photo)).set(as()).send({}).expect(400);
    expect(r.body.error.code).toBe('MEDIA_NOT_VIDEO');
    await http.post(F()).set(as()).send({ frames: 100 }).expect(400);
    await http.post(F()).send({}).expect(401);
    await http.post(F('00000000-0000-4000-8000-000000000000')).set(as()).send({}).expect(404);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
    const none = (await http.get(F()).set(as()).expect(200)).body;
    expect(none).toEqual({ search: null, workers: [] });
  });

  it('gives the search to a worker that can find text, with the one video and nothing else', async () => {
    const search = (await http.post(F()).set(as()).send({}).expect(202)).body;
    ids.job = search.id;
    expect(search).toMatchObject({ status: 'queued', covers: null, errorMessage: null });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.text_search.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toEqual({ jobId: search.id });

    // A worker that only processes video does not take it.
    expect(await claim(plain.key)).toBeNull();
    finder = await device('AI-01', [...VIDEO_CAPS, 'media.find_text']);
    const listed = (await http.get(F()).set(as()).expect(200)).body;
    expect(listed.workers).toEqual([{ id: finder.id, name: 'AI-01', online: true }]);
    const job = await claim(finder.key);
    expect(job).toMatchObject({ id: search.id, kind: 'media.find_text' });
    expect(job.input).toEqual({ assetId: ids.video });
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.video}`)
      .set(agent(finder.key))
      .expect(200);
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.other}`)
      .set(agent(finder.key))
      .expect(404);
    await http
      .get(`/api/v1/agent/jobs/${job.id}/files/${ids.video}`)
      .set(agent(plain.key))
      .expect(403);
    expect((await http.get(F()).set(as()).expect(200)).body.search).toMatchObject({
      status: 'running',
      deviceName: 'AI-01',
      covers: null,
    });
  });

  it('offers the areas found as areas to cover: inside the frame, blurred, twelve at most', async () => {
    await finish(finder.key, ids.job, {
      status: 'completed',
      result: {
        frames: 24,
        areas: [
          { x: 21.1, y: 78.2, w: 59.3, h: 6.1, share: 0.75, color: '#F07810' },
          { x: 90, y: 95, w: 20, h: 9, share: 1 },
          { x: 5, y: 5, w: 0.4, h: 3, share: 1 },
          { x: 1, y: 1, w: 10, h: 5, share: 0.5 },
          { x: 50, y: 1, w: 10, h: 5, share: 0.5 },
          { x: 70, y: 1, w: 10, h: 5, share: 0.5 },
        ],
      },
    });
    const { search } = (await http.get(F()).set(as()).expect(200)).body;
    expect(search.status).toBe('completed');
    // An area that comes with the colour around it is filled with that colour; the others are blurred.
    expect(search.covers).toEqual([
      { x: 21.1, y: 78.2, w: 59.3, h: 6.1, mode: 'color', color: '#f07810' },
      { x: 90, y: 95, w: 10, h: 5, mode: 'blur', color: '#000000' },
      { x: 1, y: 1, w: 10, h: 5, mode: 'blur', color: '#000000' },
      { x: 50, y: 1, w: 10, h: 5, mode: 'blur', color: '#000000' },
      { x: 70, y: 1, w: 10, h: 5, mode: 'blur', color: '#000000' },
    ]);
    // What the search offers is accepted as it is by a video job.
    const job = (
      await http
        .post(`${C}/assets/${ids.video}/process-video`)
        .set(as())
        .send({ presets: ['story'], covers: search.covers })
        .expect(202)
    ).body;
    await finish(plain.key, (await claim(plain.key)).id, {
      status: 'failed',
      errorCode: 'MEDIA_FAILED',
      errorMessage: 'Thử nghiệm',
    });
    expect(job.id).toBeTruthy();
    // The other video has no search of its own.
    expect((await http.get(F(ids.other)).set(as()).expect(200)).body.search).toBeNull();
  });

  it('says so when a worker returns something that is not a list of areas', async () => {
    const search = (await http.post(F(ids.other)).set(as()).send({}).expect(202)).body;
    expect((await claim(finder.key)).id).toBe(search.id);
    await finish(finder.key, search.id, { status: 'completed', result: { areas: 'everywhere' } });
    const got = (await http.get(F(ids.other)).set(as()).expect(200)).body.search;
    expect(got).toMatchObject({ status: 'completed', covers: null });
    expect(got.errorMessage).toContain('không đọc được');
  });

  it('prints subtitles on the covered area only with an area, on a worker that knows how', async () => {
    const V = `${C}/assets/${ids.video}/process-video`;
    const subtitleId = (
      await http
        .post(`${C}/assets/${ids.video}/subtitles`)
        .set(as())
        .send({
          mode: 'import',
          language: 'vi',
          file: '1\n00:00:01,000 --> 00:00:03,000\nXin chào\n',
        })
        .expect(201)
    ).body.id;
    const style = { size: 'medium', position: 'cover' };
    const refused = await http
      .post(V)
      .set(as())
      .send({ presets: ['story'], subtitleId, subtitleStyle: style })
      .expect(400);
    expect(refused.body.error.code).toBe('VALIDATION_FAILED');
    const band = { x: 0, y: 78, w: 100, h: 16 };
    const job = (
      await http
        .post(V)
        .set(as())
        .send({ presets: ['story'], subtitleId, subtitleStyle: style, covers: [band] })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('đặt phụ đề đè lên vùng che');
    expect(await claim(plain.key)).toBeNull();
    expect(await claim(finder.key)).toBeNull();
    const able = await device('VIDEO-02', [...VIDEO_CAPS, 'media.video.subtitle_on_cover']);
    const claimed = await claim(able.key);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input.subtitleStyle).toEqual(style);
    expect(claimed.input.covers).toEqual([{ ...band, mode: 'blur', color: '#000000' }]);
  });
});
