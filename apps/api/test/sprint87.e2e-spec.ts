import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { jobFeatures, jobInputFor, processVideoSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 87 (Media AI): music under a processed video. An audio of the library (or a video, for
 * its sound) is laid under the whole output of a video job; it is one more Worker feature, and
 * the worker that takes the job may fetch that file too.
 */
const OWNER = {
  email: 'owner87@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Nhạc Nền',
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
const OLD = ['diagnostics', 'media.video'];
const NEW = [...OLD, 'media.video.music'];

describe('Sprint 87 (e2e): music under a processed video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let music = '';
  let other = '';
  let photo = '';
  let banned = '';
  let oldId = '';
  let oldKey = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const V = () => `${C}/assets/${video}/process-video`;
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

  const asset = async (title: string, name: string, data: Buffer) =>
    (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=${title}`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent(name))
        .send(data)
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = await asset('Video gốc', 'goc.mp4', mp4('a'));
    other = await asset('Video khác', 'khac.mp4', mp4('b'));
    music = await asset('Nhạc vui', 'nhac.mp3', MP3);
    banned = await asset('Nhạc cấm', 'cam.mp3', Buffer.concat([MP3, Buffer.from('x')]));
    photo = await asset('Ảnh', 'anh.png', PNG);
    await http
      .patch(`${C}/assets/${banned}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    ({ id: oldId, key: oldKey } = await pair('MAY-CU', OLD));
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('has no music unless asked, at about a third of the volume, and is its own Worker feature', () => {
    const plain = processVideoSchema.parse({ presets: ['story'] });
    expect(plain).toMatchObject({ musicAssetId: null, musicVolume: 0.35, duckMusic: true });
    expect(jobFeatures('media.video', plain)).toEqual([]);
    const asked = { ...plain, musicAssetId: '00000000-0000-4000-8000-000000000001' };
    expect(jobFeatures('media.video', asked)).toEqual(['media.video.music']);
    const old = jobInputFor('media.video', plain, OLD);
    for (const f of ['musicAssetId', 'musicVolume', 'duckMusic']) expect(old).not.toHaveProperty(f);
    expect(jobInputFor('media.video', asked, NEW)).toMatchObject({
      musicAssetId: asked.musicAssetId,
      musicVolume: 0.35,
      duckMusic: true,
    });
  });

  it('refuses music that is not a usable sound of this library', async () => {
    const refused = async (body: object, status = 400) =>
      (
        await http
          .post(V())
          .set(as())
          .send({ presets: ['story'], ...body })
          .expect(status)
      ).body.error.code as string;
    await refused({ musicAssetId: 'nhac' });
    await refused({ musicAssetId: music, musicVolume: 2 });
    await refused({ musicAssetId: music, duckMusic: 'yes' });
    expect(await refused({ musicAssetId: photo })).toBe('MEDIA_NOT_AUDIO');
    expect(await refused({ musicAssetId: banned })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await refused({ musicAssetId: video })).toBe('MEDIA_MUSIC_INVALID');
    await refused({ musicAssetId: '00000000-0000-4000-8000-000000000009' }, 404);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('gives an older Worker a plain job without the new fields', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'] })
        .expect(202)
    ).body;
    const claimed = await claim(oldKey);
    expect(claimed.id).toBe(job.id);
    for (const f of ['musicAssetId', 'musicVolume', 'duckMusic'])
      expect(claimed.input).not.toHaveProperty(f);
    // A job without music lets its worker read the video, and no other file.
    await http.get(`/api/v1/agent/jobs/${job.id}/files/${video}`).set(agent(oldKey)).expect(200);
    await http.get(`/api/v1/agent/jobs/${job.id}/files/${music}`).set(agent(oldKey)).expect(404);
    await fail(oldKey, job.id);
  });

  it('refuses the job for a chosen machine whose Worker is too old', async () => {
    const r = await http
      .post(V())
      .set(as())
      .send({ presets: ['story'], musicAssetId: music, targetDeviceId: oldId })
      .expect(409);
    expect(r.body.error.code).toBe('MEDIA_WORKER_OUTDATED');
    expect(r.body.error.message).toContain('lồng nhạc nền vào video');
  });

  it('waits for a Worker that knows how, lets it fetch the music, and says so on the result', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['story'], musicAssetId: music, musicVolume: 0.35, duckMusic: false })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('lồng nhạc nền vào video');
    expect(await claim(oldKey)).toBeNull();
    const fresh = await pair('MAY-MOI', NEW);
    expect((await listed(job.id)).waitingNote).toBeNull();
    const claimed = await claim(fresh.key, NEW);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).toMatchObject({
      musicAssetId: music,
      musicVolume: 0.35,
      duckMusic: false,
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ musicAssetId: music });

    // The worker may read the video and the music of its job, and nothing else.
    const file = (id: string) =>
      http.get(`/api/v1/agent/jobs/${job.id}/files/${id}`).set(agent(fresh.key));
    await file(video).expect(200);
    await file(music).expect(200);
    await file(other).expect(404);
    await file(banned).expect(404);
    await file(photo).expect(404);
    await file(music).set(agent(oldKey)).expect(403);

    // The video it sends back is a new item traced to the video and the music.
    const saved = (
      await http
        .post(`/api/v1/agent/jobs/${job.id}/outputs?preset=story`)
        .set(agent(fresh.key))
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('story.mp4'))
        .send(mp4('out'))
        .expect(201)
    ).body;
    const [version] = await db`
      SELECT note, source_asset_ids FROM content.item_versions WHERE item_id = ${saved.itemId}`;
    expect(version!.note).toContain('có nhạc nền');
    expect([...version!.source_asset_ids].sort()).toEqual([video, music].sort());
    await fail(fresh.key, job.id);
  });

  it('takes the sound of another video of the library as music', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({ presets: ['original'], musicAssetId: other })
        .expect(202)
    ).body;
    expect(job.id).toBeTruthy();
  });
});
