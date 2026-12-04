import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { COVER_PIECES_MAX, jobInputFor, videoCoverSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 104 (Media AI): the search for old text says where its text is line by line, and an
 * erased area is erased just there and then: a short line leaves a small patch, and nothing is
 * patched between lines. A worker from before is not shown the pieces and erases the whole area.
 */
const OWNER = {
  email: 'owner104@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Xóa chữ',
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
const VIDEO_CAPS = [
  'diagnostics',
  'media.video',
  'media.video.subtitles',
  'media.video.covers',
  'media.cover_times',
  'media.cover_erase',
];
const AREA = { x: 10, y: 80, w: 80, h: 4, mode: 'erase', color: '#101010' } as const;
const LONG = { x: 10, y: 80, w: 80, h: 4, toSec: 2 };
const SHORT = { x: 40, y: 80.1, w: 20, h: 3.9, fromSec: 1.5, toSec: 4 };

describe('Sprint 104: the pieces of an area', () => {
  it('are boxes with times, a few dozen at most', () => {
    expect(videoCoverSchema.parse({ ...AREA, pieces: [LONG, SHORT] }).pieces).toEqual([
      LONG,
      SHORT,
    ]);
    const ok = (pieces: unknown) => videoCoverSchema.safeParse({ ...AREA, pieces }).success;
    expect(ok(Array(COVER_PIECES_MAX + 1).fill(LONG))).toBe(false);
    expect(ok([{ ...LONG, w: 0.1 }])).toBe(false);
    expect(ok([{ ...LONG, mode: 'erase' }])).toBe(false);
  });

  it('are not shown to a worker from before, which erases the whole area instead', () => {
    const job = { covers: [{ ...AREA, pieces: [LONG, SHORT] }] };
    expect(jobInputFor('media.video', job, VIDEO_CAPS)).toEqual({ covers: [AREA] });
    expect(jobInputFor('media.video', job, [...VIDEO_CAPS, 'media.cover_pieces'])).toEqual(job);
  });
});

describe('Sprint 104 (e2e): an area is erased line by line', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let covers: object[] = [];
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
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

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video có phụ đề`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'chu.mp4')
        .send(mp4('a'))
        .expect(201)
    ).body.id;
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('offers the pieces a search found with an erased area', async () => {
    const finder = await device('AI-01', ['diagnostics', 'media.find_text']);
    const F = `${C}/assets/${video}/find-text`;
    const search = (await http.post(F).set(as()).send({}).expect(202)).body;
    expect((await claim(finder.key)).id).toBe(search.id);
    await finish(finder.key, search.id, {
      status: 'completed',
      result: {
        frames: 20,
        areas: [
          {
            ...{ x: 10, y: 80, w: 80, h: 4, share: 1, color: '#101010', busy: 10 },
            pieces: [
              { ...LONG, first: 0, last: 3 },
              { ...SHORT, first: 4, last: 7 },
            ],
          },
        ],
      },
    });
    const { search: done } = (await http.get(F).set(as()).expect(200)).body;
    expect(done.covers).toEqual([{ ...AREA, pieces: [LONG, SHORT] }]);
    covers = done.covers;
  });

  it('gives a job with pieces to any worker that erases, the pieces only to one that knows them', async () => {
    const send = () =>
      http
        .post(`${C}/assets/${video}/process-video`)
        .set(as())
        .send({ presets: ['story'], covers })
        .expect(202);
    const first = (await send()).body;
    expect(first.waitingNote ?? null).toBeNull();
    const old = await device('VIDEO-01', VIDEO_CAPS);
    const was = await claim(old.key);
    expect(was.id).toBe(first.id);
    expect(was.input.covers).toEqual([AREA]);
    const second = (await send()).body;
    const now = await device('VIDEO-02', [...VIDEO_CAPS, 'media.cover_pieces']);
    const job = await claim(now.key);
    expect(job.id).toBe(second.id);
    expect(job.input.covers).toEqual([{ ...AREA, pieces: [LONG, SHORT] }]);
  });
});
