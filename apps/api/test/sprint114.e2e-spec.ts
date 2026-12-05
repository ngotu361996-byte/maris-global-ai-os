import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  assembleVideoSchema,
  maybeCoversFromTextAreas,
  type TextAreasResult,
} from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 114 (Media AI, video assembly, asked by the owner): the lines of the script stay at one
 * place low in the frame, the owner's logo goes over the source's, and text the search read
 * unsurely is offered to tick rather than dropped.
 */
const OWNER = {
  email: 'owner114@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Logo riêng',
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
const NONE = '00000000-0000-4000-8000-000000000000';
/** A worker as Sprint 112 left it. */
const OLD = [
  'diagnostics',
  'media.video',
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
  'media.assemble.text_on_cover',
  'media.assemble.subtitles',
  'media.assemble.text_color',
  'media.assemble.stills',
  'media.assemble.captions',
];
/** A sure subtitle line, and a title read unsurely among blips of the product. */
const RESULT: TextAreasResult = {
  frames: 40,
  areas: [
    { x: 14, y: 76, w: 73, h: 3.5, share: 1, text: '需要的左下角带走', sure: 1, color: '#9aa0aa' },
    {
      x: 13.5,
      y: 46,
      w: 65.7,
      h: 2.1,
      share: 0.16,
      text: '双排工颗磁刀立',
      sure: 0.59,
      pieces: [
        { x: 39, y: 44, w: 19, h: 6, first: 0, last: 0, toSec: 0.5, color: '#868a98' },
        {
          x: 20,
          y: 44.6,
          w: 59.6,
          h: 4.3,
          first: 20,
          last: 26,
          fromSec: 10,
          toSec: 13.5,
          color: '#98a0b7',
        },
      ],
    },
    { x: 50, y: 30, w: 30, h: 5, share: 0.5, text: '盒子', sure: 0.3 },
  ],
};

describe("Sprint 114: lines at one place, the owner's logo", () => {
  it("keeps lines on the bands unless asked, and fills in the logo's look", () => {
    const made = assembleVideoSchema.parse({ clips: [{ assetId: NONE }] });
    // Left out, so the job reads as before for a worker that does not know them.
    expect(made).not.toHaveProperty('captionAt');
    expect(made).not.toHaveProperty('logoAssetId');
    expect(made).not.toHaveProperty('logo');
    const logo = assembleVideoSchema.parse({
      clips: [{ assetId: NONE }],
      captionAt: 'fixed',
      logoAssetId: NONE,
      logo: { position: 'top-left', sizePct: 22 },
    });
    expect(logo.logo).toEqual({ position: 'top-left', sizePct: 22, opacity: 1, marginPct: 3 });
    expect(() =>
      assembleVideoSchema.parse({ clips: [{ assetId: NONE }], captionAt: 'top' }),
    ).toThrow();
  });

  it('offers only the steady lines of unsure text', () => {
    const maybe = maybeCoversFromTextAreas(RESULT);
    expect(maybe).toHaveLength(1);
    expect(maybe[0]).toMatchObject({ x: 20, y: 44.6, w: 59.6, h: 4.3, fromSec: 10, toSec: 13.5 });
  });
});

describe('Sprint 114 (e2e): logo and unsure text', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { video: '', logo: '', banned: '', job: '' };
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

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.video = await asset('Máy câu', 'a.mp4', mp4('a'));
    ids.logo = await asset('Logo', 'logo.png', png('logo'));
    ids.banned = await asset('Logo mượn', 'banned.png', png('banned'), 'restricted');
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('gives the unsure text of a search beside what it will cover', async () => {
    const finder = await device('AI-01', ['diagnostics', 'media.find_text']);
    const F = `${C}/assets/${ids.video}/find-text`;
    const search = (await http.post(F).set(as()).send({}).expect(202)).body;
    expect(search.maybeCovers).toBeNull();
    expect((await claim(finder.key)).id).toBe(search.id);
    await http
      .post(`/api/v1/agent/jobs/${search.id}/finish`)
      .set(agent(finder.key))
      .send({ status: 'completed', result: RESULT })
      .expect(200);
    const { search: done } = (await http.get(F).set(as()).expect(200)).body;
    expect(done.covers).toHaveLength(1);
    expect(done.maybeCovers).toHaveLength(1);
    expect(done.maybeTexts).toEqual(['双排工颗磁刀立']);
  });

  it('refuses a logo that is not a picture or may not be used, and queues nothing', async () => {
    const send = (logoAssetId: string) =>
      http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.video }], logoAssetId });
    expect((await send(ids.video).expect(400)).body.error.code).toBe('MEDIA_NOT_IMAGE');
    expect((await send(ids.banned).expect(400)).body.error.code).toBe('MEDIA_RIGHTS_RESTRICTED');
    await send(NONE).expect(404);
    const [n] =
      await db`SELECT count(*)::int AS n FROM infra.worker_jobs WHERE kind = 'media.assemble'`;
    expect(n!.n).toBe(0);
  });

  it('keeps a job with a logo and fixed lines for a worker that knows how, which may read the logo', async () => {
    const old = await device('VIDEO-01', OLD);
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({
          clips: [{ assetId: ids.video, caption: 'Phanh kép chống rối dây.' }],
          captionAt: 'fixed',
          logoAssetId: ids.logo,
          logo: { position: 'top-left', sizePct: 22 },
        })
        .expect(202)
    ).body;
    ids.job = queued.id;
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [
      ...OLD,
      'media.assemble.caption_place',
      'media.assemble.logo',
    ]);
    const job = await claim(worker.key);
    expect(job.id).toBe(ids.job);
    expect(job.input).toMatchObject({
      captionAt: 'fixed',
      logoAssetId: ids.logo,
      logo: { position: 'top-left', sizePct: 22, opacity: 1, marginPct: 3 },
    });
    const file = (id: string) =>
      http.get(`/api/v1/agent/jobs/${job.id}/files/${id}`).set(agent(worker.key));
    await file(ids.logo).expect(200);
    await file(ids.banned).expect(404);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND metadata->>'jobId' = ${ids.job}`;
    expect(audit!.metadata).toMatchObject({ captionAt: 'fixed', logoAssetId: ids.logo });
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
    expect([...version!.source_asset_ids].sort()).toEqual([ids.video, ids.logo].sort());
    expect(version!.note).toContain('có logo');
  });
});
