import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  assembleVideoSchema,
  coversFromTextAreas,
  jobFeatures,
  textAreaSeconds,
  videoCoverSchema,
} from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 96 (Media AI): the search for old text says when each text shows, and an area is then
 * covered only while its text shows, in a processed video and in an assembly. Only a worker that
 * knows how gets such a job; an area without times is covered for the whole video, as before.
 */
const OWNER = {
  email: 'owner96@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Che chữ',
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
const VIDEO_CAPS = ['diagnostics', 'media.video', 'media.video.subtitles', 'media.video.covers'];
const NONE = '00000000-0000-4000-8000-000000000000';
const BAND = { x: 10, y: 80, w: 80, h: 8, mode: 'color', color: '#202020' } as const;
const NOTE =
  'Worker cần cập nhật để che chữ cũ đúng lúc chữ hiện. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.';

describe('Sprint 96: when an area is covered', () => {
  it('goes from the frames the text was seen in to seconds of the video', () => {
    // 24 frames of a 12 s video, one every half second.
    expect(textAreaSeconds(6, 9, 24, 12)).toEqual({ fromSec: 2.8, toSec: 4.8 });
    expect(textAreaSeconds(0, 23, 24, 12)).toEqual({});
    expect(textAreaSeconds(0, 3, 24, 12)).toEqual({ toSec: 1.8 });
    expect(textAreaSeconds(20, 23, 24, 12)).toEqual({ fromSec: 9.8 });
  });

  it('is kept with the area, and checked', () => {
    expect(videoCoverSchema.parse({ ...BAND, fromSec: 2, toSec: 5 })).toEqual({
      ...BAND,
      fromSec: 2,
      toSec: 5,
    });
    expect(videoCoverSchema.parse(BAND)).toEqual(BAND);
    expect(videoCoverSchema.safeParse({ ...BAND, fromSec: 5, toSec: 5 }).success).toBe(false);
    expect(videoCoverSchema.safeParse({ ...BAND, fromSec: -1 }).success).toBe(false);
    expect(
      coversFromTextAreas({
        frames: 24,
        areas: [
          { x: 10, y: 40, w: 50, h: 8, share: 0.2, first: 6, last: 9, fromSec: 2.8, toSec: 4.8 },
        ],
      }),
    ).toEqual([
      { x: 10, y: 40, w: 50, h: 8, mode: 'blur', color: '#000000', fromSec: 2.8, toSec: 4.8 },
    ]);
  });

  it('asks for a newer worker only when an area has times', () => {
    expect(jobFeatures('media.video', { covers: [BAND] })).toEqual(['media.video.covers']);
    expect(jobFeatures('media.video', { covers: [BAND, { ...BAND, toSec: 3 }] })).toEqual([
      'media.video.covers',
      'media.cover_times',
    ]);
    const assembly = (covers: object[]) => ({
      ...assembleVideoSchema.parse({ clips: [{ assetId: NONE, covers }] }),
      voiceVersion: null,
    });
    expect(jobFeatures('media.assemble', assembly([BAND]))).toEqual(['media.assemble.covers']);
    expect(jobFeatures('media.assemble', assembly([{ ...BAND, fromSec: 1 }]))).toEqual([
      'media.assemble.covers',
      'media.cover_times',
    ]);
  });
});

describe('Sprint 96 (e2e): areas with times go to a worker that knows how', () => {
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
  let old = { id: '', key: '' };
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
    old = await device('VIDEO-01', [...VIDEO_CAPS, 'media.assemble', 'media.assemble.covers']);
    finder = await device('AI-01', ['diagnostics', 'media.find_text']);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('offers the times a search found with its areas', async () => {
    const search = (await http.post(F()).set(as()).send({}).expect(202)).body;
    expect((await claim(finder.key)).id).toBe(search.id);
    await finish(finder.key, search.id, {
      status: 'completed',
      result: {
        frames: 24,
        areas: [
          { x: 10, y: 80, w: 80, h: 8, share: 0.9, color: '#202020', first: 0, last: 23 },
          { x: 30, y: 40, w: 40, h: 8, share: 0.2, first: 6, last: 9, fromSec: 2.8, toSec: 4.8 },
        ],
      },
    });
    const { search: done } = (await http.get(F()).set(as()).expect(200)).body;
    expect(done.covers).toEqual([
      BAND,
      { x: 30, y: 40, w: 40, h: 8, mode: 'blur', color: '#000000', fromSec: 2.8, toSec: 4.8 },
    ]);
    ids.job = JSON.stringify(done.covers);
  });

  it('keeps a video job with times for a worker that knows how, and one without for any', async () => {
    const covers = JSON.parse(ids.job) as object[];
    const timed = (
      await http
        .post(`${C}/assets/${ids.video}/process-video`)
        .set(as())
        .send({ presets: ['story'], covers })
        .expect(202)
    ).body;
    expect(timed.waitingNote).toBe(NOTE);
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [...VIDEO_CAPS, 'media.cover_times']);
    const job = await claim(worker.key);
    expect(job.id).toBe(timed.id);
    expect(job.input.covers[1]).toMatchObject({ fromSec: 2.8, toSec: 4.8 });
    await finish(worker.key, job.id, {
      status: 'failed',
      errorCode: 'TEST_DONE',
      errorMessage: 'Thử nghiệm',
    });
    // The same areas covered for the whole video go to the worker from before.
    const whole = (
      await http
        .post(`${C}/assets/${ids.video}/process-video`)
        .set(as())
        .send({ presets: ['story'], covers: [BAND] })
        .expect(202)
    ).body;
    expect(whole.waitingNote ?? null).toBeNull();
    expect((await claim(old.key)).id).toBe(whole.id);
  });

  it('does the same for an assembly', async () => {
    const queued = (
      await http
        .post(`${C}/assemble`)
        .set(as())
        .send({ clips: [{ assetId: ids.video, covers: [{ ...BAND, fromSec: 1, toSec: 3 }] }] })
        .expect(202)
    ).body;
    expect(queued.waitingNote).toBe(NOTE);
    expect(await claim(old.key)).toBeNull();
  });
});
