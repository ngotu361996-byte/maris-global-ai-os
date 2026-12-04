import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ASSEMBLE_LIMITS, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 103 (Media AI, video assembly): a picture of the library opens the assembled video, and
 * another closes it, each shown still for a few seconds. Only a worker that knows how gets such a
 * job; the pictures are read by it and traced as sources of the video made.
 */
const OWNER = {
  email: 'owner103@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Ảnh bìa',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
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
const VIDEO_CAPS = ['diagnostics', 'media.video'];
const NONE = '00000000-0000-4000-8000-000000000000';
/** A worker as Sprint 94 left it: it knows neither erasing (Sprint 102) nor pictures. */
const OLD = [
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
  'media.assemble.text_on_cover',
  'media.assemble.subtitles',
  'media.assemble.text_color',
];
const NOTE =
  'Worker cần cập nhật để thêm ảnh mở đầu và ảnh kết cho video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.';

describe('Sprint 103: the opening and closing pictures of an assembled video', () => {
  const made = (more: Record<string, unknown>) => ({
    ...assembleVideoSchema.parse({ clips: [{ assetId: NONE }], ...more }),
    voiceVersion: null,
  });

  it('has none unless asked, shows each a few seconds, and refuses too short or too long', () => {
    expect(made({})).toMatchObject({ intro: null, outro: null });
    expect(made({ intro: { assetId: NONE } }).intro).toEqual({
      assetId: NONE,
      seconds: ASSEMBLE_LIMITS.stillSecDefault,
    });
    const ok = (extra: object) =>
      assembleVideoSchema.safeParse({ clips: [{ assetId: NONE }], ...extra }).success;
    expect(ok({ outro: { assetId: NONE, seconds: 2.5 } })).toBe(true);
    expect(ok({ outro: { assetId: NONE, seconds: 0.5 } })).toBe(false);
    expect(ok({ intro: { assetId: NONE, seconds: ASSEMBLE_LIMITS.stillSecMax + 1 } })).toBe(false);
    expect(ok({ intro: { assetId: 'x' } })).toBe(false);
    expect(ok({ intro: { assetId: NONE, text: 'thêm' } })).toBe(false);
  });

  it('asks for a newer worker only with a picture, and hides the fields from one from before', () => {
    expect(jobFeatures('media.assemble', made({}))).toEqual([]);
    expect(jobFeatures('media.assemble', made({ outro: { assetId: NONE } }))).toEqual([
      'media.assemble.stills',
    ]);
    const old = jobInputFor('media.assemble', made({}), OLD);
    expect(old).not.toHaveProperty('intro');
    expect(old).not.toHaveProperty('outro');
    const both = made({ intro: { assetId: NONE }, outro: { assetId: NONE, seconds: 2 } });
    expect(jobInputFor('media.assemble', both, [...OLD, 'media.assemble.stills'])).toEqual(both);
  });
});

describe('Sprint 103 (e2e): pictures open and close an assembled video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', cover: '', end: '', banned: '', job: '' };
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
  const asset = async (title: string, name: string, data: Buffer, rights = 'owned') =>
    (
      await upload(`${C}/assets/upload?rightsStatus=${rights}&title=${title}`, name, data).expect(
        201,
      )
    ).body.id as string;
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
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.cover = await asset('Ảnh bìa', 'cover.png', png('cover'));
    ids.end = await asset('Khung kết', 'end.png', png('end'));
    ids.banned = await asset('Ảnh mượn', 'banned.png', png('banned'), 'restricted');
    old = await device('VIDEO-01', [...VIDEO_CAPS, ...OLD]);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses a picture that is a video or may not be used, and queues nothing', async () => {
    const send = (intro: object | null, outro: object | null) =>
      http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], intro, outro });
    expect((await send({ assetId: ids.a }, null).expect(400)).body.error.code).toBe(
      'MEDIA_NOT_IMAGE',
    );
    expect((await send(null, { assetId: ids.banned }).expect(400)).body.error.code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    await send(null, { assetId: NONE }).expect(404);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('keeps a job with pictures for a worker that knows how, which may read them', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({
          clips: [{ assetId: ids.a }],
          intro: { assetId: ids.cover, seconds: 2 },
          outro: { assetId: ids.end },
          texts: [{ text: 'Gọi 0900 000 000', when: 'end', position: 'bottom', seconds: 3 }],
        })
        .expect(202)
    ).body;
    ids.job = queued.id;
    expect(queued).toMatchObject({
      status: 'queued',
      waitingNote: NOTE,
      intro: { assetId: ids.cover, seconds: 2 },
      outro: { assetId: ids.end, seconds: ASSEMBLE_LIMITS.stillSecDefault },
    });
    expect(await claim(old.key)).toBeNull();
    worker = await device('VIDEO-02', [...VIDEO_CAPS, ...OLD, 'media.assemble.stills']);
    const job = await claim(worker.key);
    expect(job.id).toBe(ids.job);
    expect(job.input).toMatchObject({
      intro: { assetId: ids.cover, seconds: 2 },
      outro: { assetId: ids.end, seconds: 3 },
    });
    const file = (id: string) =>
      http.get(`/api/v1/agent/jobs/${job.id}/files/${id}`).set(agent(worker.key));
    await file(ids.a).expect(200);
    await file(ids.cover).expect(200);
    await file(ids.end).expect(200);
    await file(ids.banned).expect(404);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND metadata->>'jobId' = ${ids.job}`;
    expect(audit!.metadata).toMatchObject({
      intro: { assetId: ids.cover, seconds: 2 },
      outro: { assetId: ids.end, seconds: 3 },
    });
  });

  it('traces the video made to its pictures', async () => {
    const saved = (
      await upload(
        `/api/v1/agent/jobs/${ids.job}/outputs?preset=assembled`,
        'assembled-1080x1920.mp4',
        mp4('x'),
        agent(worker.key),
      ).expect(201)
    ).body;
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${saved.itemId}`;
    expect([...version!.source_asset_ids].sort()).toEqual([ids.a, ids.cover, ids.end].sort());
    expect(version!.note).toContain('có ảnh mở đầu, có ảnh kết');
  });

  it('gives a job without pictures to a worker from before, without the new fields', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }] })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({ waitingNote: null, intro: null, outro: null });
    const job = await claim(old.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).not.toHaveProperty('intro');
    expect(job.input).not.toHaveProperty('outro');
  });
  it('keeps a job that erases old text for a worker that knows how (Sprint 102)', async () => {
    const erase = { x: 10, y: 80, w: 80, h: 5, mode: 'erase', color: '#101010' };
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a, covers: [erase] }] })
        .expect(202)
    ).body;
    const covers = await device('VIDEO-03', [...VIDEO_CAPS, ...OLD, 'media.cover_times']);
    expect(await claim(covers.key)).toBeNull();
    const eraser = await device('VIDEO-04', [...VIDEO_CAPS, ...OLD, 'media.cover_erase']);
    const job = await claim(eraser.key);
    expect(job.id).toBe(queued.id);
    expect(job.input.clips[0].covers[0]).toMatchObject({ mode: 'erase' });
  });
});
