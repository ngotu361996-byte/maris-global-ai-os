import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { VIDEO_COVERS_MAX, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 91 (Media AI, video assembly): each part of an assembled video may hide areas of its own
 * picture (the old text printed in its video). Only a worker that knows how gets such a job; an
 * assembly that hides nothing still goes to an older worker, which is not told of the new field.
 */
const OWNER = {
  email: 'owner91@example.com',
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
/** A worker as Sprint 64 left it. */
const S64 = [
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
];
const BAND = { x: 10, y: 80, w: 80, h: 12, mode: 'color', color: '#101010' } as const;
const BLUR = { x: 0, y: 0, w: 30, h: 10, mode: 'blur', color: '#000000' } as const;

/** A job as a worker from before Sprint 103 sees it: without the opening and closing pictures. */
const withoutStills = <T extends { intro?: unknown; outro?: unknown }>({
  intro: _intro,
  outro: _outro,
  ...rest
}: T) => rest;

describe('Sprint 91: areas to hide in the parts of an assembly', () => {
  it('hides nothing unless asked, and takes only areas inside the picture', () => {
    expect(assembleVideoSchema.parse({ clips: [{ assetId: NONE }] }).clips[0]!.covers).toEqual([]);
    const ok = (covers: unknown) =>
      assembleVideoSchema.safeParse({ clips: [{ assetId: NONE, covers }] }).success;
    expect(ok([BAND, BLUR])).toBe(true);
    expect(ok([{ x: 10, y: 80, w: 80, h: 12 }])).toBe(true);
    expect(ok([{ ...BAND, x: 30 }])).toBe(false);
    expect(ok([{ ...BAND, color: 'red' }])).toBe(false);
    expect(ok(Array.from({ length: VIDEO_COVERS_MAX + 1 }, () => BAND))).toBe(false);
    expect(ok('all')).toBe(false);
  });

  it('needs a newer worker only when a part hides something', () => {
    const plain = {
      ...assembleVideoSchema.parse({ clips: [{ assetId: NONE }] }),
      voiceVersion: null,
    };
    const hiding = {
      ...assembleVideoSchema.parse({
        clips: [{ assetId: NONE }, { assetId: NONE, startSec: 2, covers: [BAND] }],
      }),
      voiceVersion: null,
    };
    expect(jobFeatures('media.assemble', plain)).toEqual([]);
    expect(jobFeatures('media.assemble', hiding)).toEqual(['media.assemble.covers']);
    // An older worker reads its parts strictly: it is not shown the field at all.
    const old = jobInputFor('media.assemble', plain, S64) as { clips: Record<string, unknown>[] };
    expect(old.clips).toEqual([{ assetId: NONE, startSec: 0, endSec: null }]);
    expect(
      jobInputFor('media.assemble', hiding, [
        ...S64,
        'media.assemble.covers',
        'media.assemble.subtitles',
        'media.assemble.text_color',
      ]),
    ).toEqual(withoutStills(hiding));
  });
});

describe('Sprint 91 (e2e): an assembly that hides old text goes to a worker that knows how', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', b: '' };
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
    old = await device('VIDEO-01', [...VIDEO_CAPS, ...S64]);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses areas outside the picture or too many of them, and queues nothing', async () => {
    for (const covers of [
      [{ ...BAND, w: 95 }],
      [{ ...BAND, mode: 'paint' }],
      Array.from({ length: VIDEO_COVERS_MAX + 1 }, () => BAND),
    ])
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a, covers }] })
        .expect(400);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('keeps the job for a worker that can hide old text, and says why it waits', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({
          clips: [{ assetId: ids.a, endSec: 4, covers: [BAND, BLUR] }, { assetId: ids.b }],
        })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({
      status: 'queued',
      waitingNote:
        'Worker cần cập nhật để che chữ cũ trong video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata.clips).toEqual([
      { assetId: ids.a, startSec: 0, endSec: 4, covers: [BAND, BLUR], subtitleId: null },
      { assetId: ids.b, startSec: 0, endSec: null, covers: [], subtitleId: null },
    ]);
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [...VIDEO_CAPS, ...S64, 'media.assemble.covers']);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input.clips[0].covers).toEqual([BAND, BLUR]);
    expect(job.input.clips[1].covers).toEqual([]);
    // The finished video says in its version note that old text was hidden.
    await upload(
      `/api/v1/agent/jobs/${job.id}/outputs?preset=assembled`,
      'v.mp4',
      mp4('xong'),
      agent(worker.key),
    ).expect(201);
    const [version] = await db`
      SELECT note FROM content.item_versions ORDER BY created_at DESC LIMIT 1`;
    expect(version!.note).toContain('có che chữ cũ');
  });

  it('still gives an assembly that hides nothing to the older worker, without the field', async () => {
    const plain = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }, { assetId: ids.b, startSec: 1 }] })
        .expect(202)
    ).body;
    expect(plain.waitingNote).toBeNull();
    const taken = await claim(old.key);
    expect(taken.id).toBe(plain.id);
    expect(taken.input.clips).toEqual([
      { assetId: ids.a, startSec: 0, endSec: null },
      { assetId: ids.b, startSec: 1, endSec: null },
    ]);
  });
});
