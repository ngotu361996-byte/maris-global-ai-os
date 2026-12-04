import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ASSEMBLE_LIMITS, assembleVideoSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 61 (Media AI, skill vid.assemble): parts of videos of the library are laid end to end on
 * a worker, with an audio of the library as music; the result is one video item in draft.
 */
const OWNER = {
  email: 'owner61@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Dựng video',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
const MP3 = Buffer.concat([
  Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'),
  Buffer.from('nhac'),
]);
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

describe('Sprint 61: what an assembly may be asked', () => {
  it('starts as a 9:16 video with the parts at full volume and music at a fifth', () => {
    const got = assembleVideoSchema.parse({ clips: [{ assetId: NONE }] });
    expect(got).toEqual({
      clips: [{ assetId: NONE, startSec: 0, endSec: null, covers: [], subtitleId: null }],
      preset: 'story',
      fit: 'cover',
      background: '#000000',
      transition: 'none',
      intro: null,
      outro: null,
      texts: [],
      clipVolume: 1,
      musicAssetId: null,
      musicVolume: 0.2,
      voiceItemId: null,
      voiceVolume: 1,
      voiceStartSec: 0,
      duckMusic: true,
      textColor: '#ffffff',
      textOutline: '#000000',
      quality: 'standard',
      title: null,
      folderId: null,
      targetDeviceId: null,
    });
    const bad = (clips: unknown) => assembleVideoSchema.safeParse({ clips }).success;
    expect(bad([])).toBe(false);
    expect(bad([{ assetId: NONE, startSec: 3, endSec: 2 }])).toBe(false);
    expect(bad([{ assetId: NONE, startSec: 3, endSec: 3.2 }])).toBe(false);
    expect(bad(Array(ASSEMBLE_LIMITS.clipsMax + 1).fill({ assetId: NONE }))).toBe(false);
    expect(bad(Array(ASSEMBLE_LIMITS.clipsMax).fill({ assetId: NONE }))).toBe(true);
    expect(assembleVideoSchema.safeParse({ clips: [{ assetId: NONE }], speed: 2 }).success).toBe(
      false,
    );
  });
});

describe('Sprint 61 (e2e): a worker assembles a video from parts of several videos', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let memberToken = '';
  let tenantId = '';
  const ids = { a: '', b: '', banned: '', gone: '', photo: '', music: '', job: '', item: '' };
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const A = `${C}/assemble`;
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
  const refused = async (body: object, status = 400) =>
    (await http.post(A).set(as()).send(body).expect(status)).body.error.code as string;
  let old = { id: '', key: '' };
  let worker = { id: '', key: '' };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as {
      id: string;
      key: string;
    }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's61.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.b = await asset('Câu thử', 'b.mp4', mp4('b'));
    ids.banned = await asset('Video cấm', 'c.mp4', mp4('c'));
    ids.gone = await asset('Video cũ', 'd.mp4', mp4('d'));
    ids.photo = await asset('Ảnh', 'anh.png', PNG);
    ids.music = await asset('Nhạc vui', 'nhac.mp3', MP3);
    await http
      .patch(`${C}/assets/${ids.banned}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    await http.post(`${C}/assets/${ids.gone}/archive`).set(as()).expect(200);
    old = await device('VIDEO-01', VIDEO_CAPS);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('is asked by people who manage content, from usable videos and audio of this company', async () => {
    const one = { clips: [{ assetId: ids.a }] };
    await http.post(A).send(one).expect(401);
    await http.post(A).set(as(memberToken)).send(one).expect(403);
    await http.post(A).set(as()).send({ clips: [] }).expect(400);
    await http
      .post(A)
      .set(as())
      .send({ clips: [{ assetId: NONE }] })
      .expect(404);
    expect(await refused({ clips: [{ assetId: ids.a }, { assetId: ids.photo }] })).toBe(
      'MEDIA_NOT_VIDEO',
    );
    expect(await refused({ clips: [{ assetId: ids.music }] })).toBe('MEDIA_NOT_VIDEO');
    expect(await refused({ ...one, musicAssetId: ids.photo })).toBe('MEDIA_NOT_AUDIO');
    expect(await refused({ ...one, musicAssetId: ids.banned })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await refused({ clips: [{ assetId: ids.a }, { assetId: ids.banned }] })).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    expect(await refused({ clips: [{ assetId: ids.gone }] }, 409)).toBe('CONTENT_STATE');
    await http
      .post(A)
      .set(as())
      .send({ ...one, musicAssetId: NONE })
      .expect(404);
    await http
      .post(A)
      .set(as())
      .send({ ...one, folderId: NONE })
      .expect(404);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
    expect((await http.get(A).set(as()).expect(200)).body).toEqual({ assemblies: [], workers: [] });
  });

  it('gives the assembly to a worker that can assemble, with its videos and music only', async () => {
    const clips = [
      { assetId: ids.a, startSec: 1, endSec: 4 },
      { assetId: ids.b },
      { assetId: ids.a, startSec: 10, endSec: 12.5 },
    ];
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips, musicAssetId: ids.music, title: 'Review tổng hợp', preset: 'landscape' })
        .expect(202)
    ).body;
    ids.job = queued.id;
    expect(queued).toMatchObject({
      title: 'Dựng video: Review tổng hợp',
      status: 'queued',
      clips: [
        { assetId: ids.a, title: 'Mở hộp', startSec: 1, endSec: 4 },
        { assetId: ids.b, title: 'Câu thử', startSec: 0, endSec: null },
        { assetId: ids.a, title: 'Mở hộp', startSec: 10, endSec: 12.5 },
      ],
      musicAssetId: ids.music,
      output: null,
    });
    const [audit] = await db`
      SELECT target_id, metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.target_id).toBe(ids.a);
    expect(audit!.metadata).toMatchObject({
      jobId: queued.id,
      kind: 'media.assemble',
      preset: 'landscape',
      musicAssetId: ids.music,
    });

    // A worker that does not list the kind does not take it.
    expect(await claim(old.key)).toBeNull();
    worker = await device('VIDEO-02', [...VIDEO_CAPS, 'media.assemble']);
    expect((await http.get(A).set(as()).expect(200)).body.workers).toEqual([
      { id: worker.id, name: 'VIDEO-02', online: true },
    ]);
    // Nor does an older copy of the worker on that machine, which says nothing with its claim.
    expect(await claim(worker.key, null)).toBeNull();
    const job = await claim(worker.key);
    expect(job).toMatchObject({ id: queued.id, kind: 'media.assemble' });
    expect(job.input).toMatchObject({
      clips: [
        { assetId: ids.a, startSec: 1, endSec: 4 },
        { assetId: ids.b, startSec: 0, endSec: null },
        { assetId: ids.a, startSec: 10, endSec: 12.5 },
      ],
      preset: 'landscape',
      musicAssetId: ids.music,
      musicVolume: 0.2,
      clipVolume: 1,
    });
    const file = (id: string) =>
      http.get(`/api/v1/agent/jobs/${job.id}/files/${id}`).set(agent(worker.key));
    await file(ids.a).expect(200);
    await file(ids.b).expect(200);
    await file(ids.music).expect(200);
    await file(ids.banned).expect(404);
    await file(ids.photo).expect(404);
    await http.get(`/api/v1/agent/jobs/${job.id}/files/${ids.a}`).set(agent(old.key)).expect(403);
  });

  it('keeps the video once, as a video item in draft traced to every source', async () => {
    const out = (preset: string, name: string, data: Buffer, k = worker.key) =>
      upload(`/api/v1/agent/jobs/${ids.job}/outputs?preset=${preset}`, name, data, agent(k));
    expect((await out('story', 's.mp4', mp4('x')).expect(400)).body.error.code).toBe(
      'MEDIA_PRESET_NOT_IN_JOB',
    );
    expect((await out('assembled', 's.png', PNG).expect(415)).body.error.code).toBe(
      'MEDIA_OUTPUT_NOT_VIDEO',
    );
    await out('assembled', 's.mp4', mp4('x'), old.key).expect(403);
    const saved = (await out('assembled', 'assembled-1920x1080.mp4', mp4('x')).expect(201)).body;
    expect(saved.duplicate).toBe(false);
    ids.item = saved.itemId;
    expect((await out('assembled', 'again.mp4', mp4('y')).expect(201)).body).toEqual({
      itemId: saved.itemId,
      duplicate: true,
    });
    const item = (await http.get(`${C}/items/${saved.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({
      title: 'Review tổng hợp',
      kind: 'video',
      status: 'draft',
      currentVersion: 1,
      tags: ['media-worker', 'assembled'],
    });
    const [version] = await db`
      SELECT source_asset_ids FROM content.item_versions WHERE item_id = ${saved.itemId}`;
    expect([...version!.source_asset_ids].sort()).toEqual([ids.a, ids.b, ids.music].sort());
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.output_saved' AND target_id = ${saved.itemId}`;
    expect(audit!.metadata).toMatchObject({ jobId: ids.job, preset: 'assembled' });

    await finish(worker.key, ids.job, {
      status: 'completed',
      result: { outputs: [{ preset: 'assembled', itemId: saved.itemId }] },
    });
    const { assemblies } = (await http.get(A).set(as()).expect(200)).body;
    expect(assemblies).toHaveLength(1);
    expect(assemblies[0]).toMatchObject({
      id: ids.job,
      status: 'completed',
      deviceName: 'VIDEO-02',
      output: { itemId: saved.itemId, title: 'Review tổng hợp', status: 'draft' },
    });
    // People who only read content see the list too.
    await http.get(A).set(as(memberToken)).expect(200);
  });

  it('names a video without a title after its first part, and can be cancelled', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.b }, { assetId: ids.a }] })
        .expect(202)
    ).body;
    expect(queued.title).toBe('Dựng video: Câu thử');
    const X = (id: string) => `${A}/${id}/cancel`;
    await http.post(X(queued.id)).set(as(memberToken)).expect(403);
    await http.post(X(NONE)).set(as()).expect(404);
    // A job of another kind is not an assembly.
    const other = (
      await http
        .post(`${C}/assets/${ids.a}/process-video`)
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    await http.post(X(other.id)).set(as()).expect(404);
    // Music kept as an .mp4 is a video of the library; its sound may be the music.
    const mp4Music = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], musicAssetId: ids.b })
        .expect(202)
    ).body;
    expect(mp4Music.musicAssetId).toBe(ids.b);
    await http.post(X(mp4Music.id)).set(as()).expect(200);
    const cancelled = (await http.post(X(queued.id)).set(as()).expect(200)).body;
    expect(cancelled).toMatchObject({ id: queued.id, status: 'cancelled', output: null });
    const { assemblies } = (await http.get(A).set(as()).expect(200)).body;
    expect(assemblies.map((x: { id: string }) => x.id)).toEqual([mp4Music.id, queued.id, ids.job]);

    // The item of a video without a title.
    const next = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.b }] })
        .expect(202)
    ).body;
    // The video job queued above comes first for the old worker; the new one takes the assembly.
    let job = await claim(worker.key);
    if (job.id !== next.id) {
      await finish(worker.key, job.id, {
        status: 'failed',
        errorCode: 'MEDIA_FAILED',
        errorMessage: 'Thử nghiệm',
      });
      job = await claim(worker.key);
    }
    expect(job.id).toBe(next.id);
    const saved = (
      await upload(
        `/api/v1/agent/jobs/${next.id}/outputs?preset=assembled`,
        'v.mp4',
        mp4('z'),
        agent(worker.key),
      ).expect(201)
    ).body;
    const item = (await http.get(`${C}/items/${saved.itemId}`).set(as()).expect(200)).body;
    expect(item.title).toBe('Câu thử · Video dựng');
  });
});
