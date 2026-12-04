import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { VIDEO_COVERS_MAX, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 93 (Media AI, video assembly): a part of an assembled video may carry the subtitles of
 * its own video, printed over the part (on its covered area when it has one). Only a worker that
 * knows how gets such a job, and it may fetch only the subtitles the job's parts name.
 */
const OWNER = {
  email: 'owner93@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Dựng phim',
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
const VIDEO_CAPS = ['diagnostics', 'media.video'];
const NONE = '00000000-0000-4000-8000-000000000000';
/** A worker as Sprint 92 left it. */
const S92 = [
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
  'media.assemble.text_on_cover',
];
const BAND = { x: 10, y: 80, w: 80, h: 12, mode: 'color', color: '#101010' } as const;

/** A job as a worker from before Sprint 103 sees it: without the opening and closing pictures. */
const withoutStills = <T extends { intro?: unknown; outro?: unknown }>({
  intro: _intro,
  outro: _outro,
  ...rest
}: T) => rest;

describe('Sprint 93: the subtitles of the parts of an assembly', () => {
  it('prints none unless asked, and asks for a newer worker when a part has them', () => {
    const plain = {
      ...assembleVideoSchema.parse({ clips: [{ assetId: NONE }] }),
      voiceVersion: null,
    };
    expect(plain.clips[0]!.subtitleId).toBeNull();
    expect(
      assembleVideoSchema.safeParse({ clips: [{ assetId: NONE, subtitleId: 'vi' }] }).success,
    ).toBe(false);
    const subbed = {
      ...assembleVideoSchema.parse({
        clips: [{ assetId: NONE, subtitleId: NONE, covers: [BAND] }],
      }),
      voiceVersion: null,
    };
    expect(jobFeatures('media.assemble', plain)).toEqual([]);
    expect(jobFeatures('media.assemble', subbed)).toEqual([
      'media.assemble.covers',
      'media.assemble.subtitles',
    ]);
    // A worker from before is not shown the field; one that hides text keeps its areas.
    const old = jobInputFor('media.assemble', plain, S92) as { clips: Record<string, unknown>[] };
    expect(old.clips).toEqual([{ assetId: NONE, startSec: 0, endSec: null, covers: [] }]);
    expect(
      jobInputFor('media.assemble', subbed, [
        ...S92,
        'media.assemble.subtitles',
        'media.assemble.text_color',
      ]),
    ).toEqual(withoutStills(subbed));
  });
});

describe('Sprint 93 (e2e): the subtitles of a part go to a worker that knows how', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', b: '', subA: '', subB: '' };
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const A = `${C}/assemble`;
  const said = new Map<string, string[]>();
  const claim = async (k: string) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(k))
        .send({ capabilities: said.get(k) })
        .expect(200)
    ).body.job;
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
  const asset = async (title: string, name: string, data: Buffer) =>
    (await upload(`${C}/assets/upload?rightsStatus=owned&title=${title}`, name, data).expect(201))
      .body.id as string;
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

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.b = await asset('Dùng thử', 'b.mp4', mp4('b'));
    const srt = (line: string) => `1\n00:00:01,000 --> 00:00:02,500\n${line}\n`;
    const subtitle = async (assetId: string, line: string) =>
      (
        await http
          .post(`${C}/assets/${assetId}/subtitles`)
          .set(as())
          .send({ mode: 'import', language: 'vi', file: srt(line) })
          .expect(201)
      ).body.id as string;
    ids.subA = await subtitle(ids.a, 'Phao rất nhạy');
    ids.subB = await subtitle(ids.b, 'Cần câu nhẹ');
    old = await device('VIDEO-01', [...VIDEO_CAPS, ...S92]);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses subtitles of another video, and queues nothing', async () => {
    const res = await http
      .post(A)
      .set(as())
      .send({ clips: [{ assetId: ids.a, subtitleId: ids.subB }] })
      .expect(400);
    expect(res.body.error.code).toBe('MEDIA_SUBTITLE_INVALID');
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('keeps the job for a worker that prints subtitles, which may fetch only those named', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({
          clips: [
            { assetId: ids.a, subtitleId: ids.subA, covers: [BAND] },
            { assetId: ids.b, startSec: 1 },
          ],
        })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({
      status: 'queued',
      waitingNote:
        'Worker cần cập nhật để in phụ đề lên video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [...VIDEO_CAPS, ...S92, 'media.assemble.subtitles']);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input.clips.map((c: { subtitleId: string | null }) => c.subtitleId)).toEqual([
      ids.subA,
      null,
    ]);
    const cues = (id?: string) =>
      http
        .get(`/api/v1/agent/jobs/${job.id}/subtitle${id ? `?subtitleId=${id}` : ''}`)
        .set(agent(worker.key));
    expect((await cues(ids.subA).expect(200)).body.cues).toEqual([
      { start: 1, end: 2.5, text: 'Phao rất nhạy' },
    ]);
    // Not the subtitles of a part that asked for none, nor without saying which, nor another worker.
    await cues(ids.subB).expect(404);
    await cues().expect(404);
    await http
      .get(`/api/v1/agent/jobs/${job.id}/subtitle?subtitleId=${ids.subA}`)
      .set(agent(old.key))
      .expect(403);
    await upload(
      `/api/v1/agent/jobs/${job.id}/outputs?preset=assembled`,
      'v.mp4',
      mp4('xong'),
      agent(worker.key),
    ).expect(201);
    const [version] = await db`
      SELECT note FROM content.item_versions ORDER BY created_at DESC LIMIT 1`;
    expect(version!.note).toContain('có che chữ cũ, có phụ đề');
  });

  it('still gives an assembly without subtitles to the worker from before', async () => {
    const plain = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a, covers: [BAND] }] })
        .expect(202)
    ).body;
    expect(plain.waitingNote).toBeNull();
    const taken = await claim(old.key);
    expect(taken.id).toBe(plain.id);
    expect(taken.input.clips).toEqual([
      { assetId: ids.a, startSec: 0, endSec: null, covers: [BAND] },
    ]);
  });
});
