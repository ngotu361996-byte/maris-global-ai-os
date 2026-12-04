import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ASSEMBLE_LIMITS, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 63 (Media AI, the rest of skill vid.assemble): a voice-over of the output library is laid
 * over an assembled video, and the music gives way while it speaks. Workers from before do not get
 * such a job; the voice's own sources carry over to the video.
 */
const OWNER = {
  email: 'owner63@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Lồng tiếng',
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
const MP3 = Buffer.concat([
  Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'),
  Buffer.from('giong'),
]);
const VIDEO_CAPS = ['diagnostics', 'media.video'];
const NONE = '00000000-0000-4000-8000-000000000000';

describe('Sprint 63: what an assembly may be asked', () => {
  const clips = [{ assetId: NONE }];
  it('has no voice unless asked, and lowers the music under a voice', () => {
    const plain = assembleVideoSchema.parse({ clips });
    expect(plain).toMatchObject({ voiceItemId: null, voiceVolume: 1, duckMusic: true });
    const ok = (extra: object) => assembleVideoSchema.safeParse({ clips, ...extra }).success;
    expect(ok({ voiceItemId: NONE, voiceVolume: 0.5, duckMusic: false })).toBe(true);
    expect(ok({ voiceItemId: 'x' })).toBe(false);
    expect(ok({ voiceVolume: 2 })).toBe(false);
    // The version is chosen by MARIS, never by the person asking.
    expect(ok({ voiceItemId: NONE, voiceVersion: 3 })).toBe(false);
  });

  it('needs a worker that knows voices, and hides the fields from one that does not', () => {
    const plain = { ...assembleVideoSchema.parse({ clips }), voiceVersion: null };
    const voiced = { ...plain, voiceItemId: NONE, voiceVersion: 1 };
    expect(jobFeatures('media.assemble', plain)).toEqual([]);
    expect(jobFeatures('media.assemble', voiced)).toEqual(['media.assemble.voice']);
    const old = jobInputFor('media.assemble', plain, [
      'media.assemble',
      'media.assemble.transition',
      'media.assemble.texts',
    ]) as Record<string, unknown>;
    for (const k of ['voiceItemId', 'voiceVersion', 'voiceVolume', 'duckMusic'])
      expect(k in old).toBe(false);
    expect('texts' in old && 'transition' in old).toBe(true);
    const now = jobInputFor('media.assemble', voiced, [
      'media.assemble',
      'media.assemble.transition',
      'media.assemble.texts',
      'media.assemble.voice',
    ]);
    // Such a worker is from before the voice could start later (Sprint 64): it is not told of it.
    // Nor of the colour of the texts (Sprint 94).
    const {
      voiceStartSec: _later,
      textColor: _colour,
      textOutline: _outline,
      intro: _intro,
      outro: _outro,
      ...known
    } = voiced;
    // Nor of the parts' areas to hide (Sprint 91).
    expect(now).toEqual({
      ...known,
      clips: known.clips.map(({ covers: _covers, subtitleId: _subtitleId, ...c }) => c),
    });
  });
});

describe('Sprint 63 (e2e): a voice-over is laid over an assembled video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', script: '', voice: '', clip: '', empty: '', job: '' };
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
  const item = async (title: string, kind: string) =>
    (await http.post(`${C}/items`).set(as()).send({ title, kind }).expect(201)).body.id as string;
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
  /** A worker as Sprint 62 left it: fades and texts, no voice. */
  const OLD = [
    ...VIDEO_CAPS,
    'media.assemble',
    'media.assemble.transition',
    'media.assemble.texts',
  ];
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
    ids.script = await asset('Lời thoại gốc', 'loi.mp4', mp4('s'));
    // A voice made from another source: that source must follow it into the video.
    ids.voice = await item('Giọng đọc tiếng Việt', 'audio');
    await upload(
      `${C}/items/${ids.voice}/versions/upload?sourceAssetIds=${ids.script}`,
      'giong.mp3',
      MP3,
    ).expect(201);
    ids.clip = await item('Một video', 'video');
    await upload(`${C}/items/${ids.clip}/versions/upload`, 'v.mp4', mp4('v')).expect(201);
    ids.empty = await item('Giọng chưa có tệp', 'audio');
    old = await device('VIDEO-01', OLD);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('takes as voice only an audio item with a file', async () => {
    const ask = (voiceItemId: string) =>
      http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], voiceItemId });
    await ask(NONE).expect(404);
    for (const id of [ids.clip, ids.empty])
      expect((await ask(id).expect(400)).body.error.code).toBe('MEDIA_VOICE_INVALID');
    // An asset of the source library is not an item.
    await ask(ids.a).expect(404);
    await http
      .post(A)
      .set(as())
      .send({ clips: [{ assetId: ids.a }], voiceItemId: ids.voice, voiceVersion: 1 })
      .expect(400);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('gives the job to a worker that knows voices, with the version fixed when it was asked', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], voiceItemId: ids.voice, voiceVolume: 0.8 })
        .expect(202)
    ).body;
    ids.job = queued.id;
    expect(queued).toMatchObject({
      status: 'queued',
      voiceItemId: ids.voice,
      waitingNote:
        'Worker cần cập nhật để lồng giọng đọc vào video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ voiceItemId: ids.voice, voiceVersion: 1 });
    expect(await claim(old.key)).toBeNull();

    // A newer version of the voice does not change what this job reads.
    await upload(`${C}/items/${ids.voice}/versions/upload`, 'giong2.mp3', MP3).expect(201);
    worker = await device('VIDEO-02', [...OLD, 'media.assemble.voice']);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).toMatchObject({
      voiceItemId: ids.voice,
      voiceVersion: 1,
      voiceVolume: 0.8,
      duckMusic: true,
    });
    const file = (itemId: string, k = worker.key) =>
      http.get(`/api/v1/agent/jobs/${job.id}/items/${itemId}`).set(agent(k));
    await file(ids.voice).expect(200);
    await file(ids.clip).expect(404);
    await file(ids.voice, old.key).expect(403);
  });

  it('traces the video to the sources of its voice too', async () => {
    const saved = (
      await upload(
        `/api/v1/agent/jobs/${ids.job}/outputs?preset=assembled`,
        'assembled.mp4',
        mp4('x'),
        agent(worker.key),
      ).expect(201)
    ).body;
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${saved.itemId}`;
    expect([...version!.source_asset_ids].sort()).toEqual([ids.a, ids.script].sort());
    expect(version!.note).toContain('giọng đọc “Giọng đọc tiếng Việt”');
  });

  it('still gives a job without a voice to the older worker, without the new fields', async () => {
    const plain = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }] })
        .expect(202)
    ).body;
    expect(plain).toMatchObject({ voiceItemId: null, waitingNote: null });
    const taken = await claim(old.key);
    expect(taken.id).toBe(plain.id);
    for (const k of ['voiceItemId', 'voiceVersion', 'voiceVolume', 'duckMusic'])
      expect(k in taken.input).toBe(false);
    expect(taken.input).toMatchObject({ transition: 'none', texts: [] });
  });
});
