import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ASSEMBLE_LIMITS, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 64 (Media AI, video assembly): the voice-over may start later in the assembled video.
 * Only a worker that knows how gets such a job; a voice from the start still goes to a worker of
 * Sprint 63, which is not told of the new field.
 */
const OWNER = {
  email: 'owner64@example.com',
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
const MP3 = Buffer.concat([
  Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'),
  Buffer.from('giong'),
]);
const VIDEO_CAPS = ['diagnostics', 'media.video'];
const NONE = '00000000-0000-4000-8000-000000000000';

describe('Sprint 64: when the voice of an assembly starts', () => {
  const clips = [{ assetId: NONE }];
  const S63 = [
    'media.assemble',
    'media.assemble.transition',
    'media.assemble.texts',
    'media.assemble.voice',
  ];
  it('starts with the video unless asked, and never after the longest video', () => {
    expect(assembleVideoSchema.parse({ clips }).voiceStartSec).toBe(0);
    const ok = (voiceStartSec: unknown) =>
      assembleVideoSchema.safeParse({ clips, voiceItemId: NONE, voiceStartSec }).success;
    expect(ok(2.5)).toBe(true);
    expect(ok(ASSEMBLE_LIMITS.totalMaxSec)).toBe(true);
    expect(ok(-1)).toBe(false);
    expect(ok(ASSEMBLE_LIMITS.totalMaxSec + 1)).toBe(false);
    expect(ok('5')).toBe(false);
  });

  it('needs a newer worker only when the voice starts later', () => {
    const plain = { ...assembleVideoSchema.parse({ clips }), voiceVersion: null };
    const voiced = { ...plain, voiceItemId: NONE, voiceVersion: 1 };
    const later = { ...voiced, voiceStartSec: 4 };
    expect(jobFeatures('media.assemble', voiced)).toEqual(['media.assemble.voice']);
    expect(jobFeatures('media.assemble', later)).toEqual([
      'media.assemble.voice',
      'media.assemble.voice_start',
    ]);
    // A start without a voice asks nothing of the worker.
    expect(jobFeatures('media.assemble', { ...plain, voiceStartSec: 4 })).toEqual([]);
    const old = jobInputFor('media.assemble', voiced, S63) as Record<string, unknown>;
    expect('voiceStartSec' in old).toBe(false);
    expect(old.voiceItemId).toBe(NONE);
    // A worker of this sprint is from before the parts' areas to hide (Sprint 91) and the colour
    // of the texts (Sprint 94).
    const {
      textColor: _colour,
      textOutline: _outline,
      intro: _intro,
      outro: _outro,
      ...known
    } = later;
    expect(jobInputFor('media.assemble', later, [...S63, 'media.assemble.voice_start'])).toEqual({
      ...known,
      clips: later.clips.map(({ covers: _covers, subtitleId: _subtitleId, ...c }) => c),
    });
  });
});

describe('Sprint 64 (e2e): a voice that starts later goes to a worker that knows how', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', voice: '' };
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
  /** A worker as Sprint 63 left it: a voice, from the start of the video only. */
  const S63 = [
    ...VIDEO_CAPS,
    'media.assemble',
    'media.assemble.transition',
    'media.assemble.texts',
    'media.assemble.voice',
  ];
  let old = { id: '', key: '' };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.voice = await item('Giọng đọc tiếng Việt', 'audio');
    await upload(`${C}/items/${ids.voice}/versions/upload`, 'giong.mp3', MP3).expect(201);
    old = await device('VIDEO-01', S63);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses a start that is not a time within the longest video', async () => {
    for (const voiceStartSec of [-1, ASSEMBLE_LIMITS.totalMaxSec + 1, '0:05'])
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], voiceItemId: ids.voice, voiceStartSec })
        .expect(400);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('keeps the job for a worker that can start a voice later, and says why it waits', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], voiceItemId: ids.voice, voiceStartSec: 2.5 })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({
      status: 'queued',
      waitingNote:
        'Worker cần cập nhật để cho giọng đọc bắt đầu giữa video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ voiceItemId: ids.voice, voiceStartSec: 2.5 });
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [...S63, 'media.assemble.voice_start']);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).toMatchObject({ voiceItemId: ids.voice, voiceStartSec: 2.5 });
  });

  it('still gives a voice from the start to the older worker, without the new field', async () => {
    const plain = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], voiceItemId: ids.voice })
        .expect(202)
    ).body;
    expect(plain.waitingNote).toBeNull();
    const taken = await claim(old.key);
    expect(taken.id).toBe(plain.id);
    expect('voiceStartSec' in taken.input).toBe(false);
    expect(taken.input).toMatchObject({ voiceItemId: ids.voice, voiceVersion: 1 });
  });
});
