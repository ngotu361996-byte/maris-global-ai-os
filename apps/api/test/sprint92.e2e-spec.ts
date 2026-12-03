import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { VIDEO_COVERS_MAX, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 92 (Media AI, video assembly): a text of an assembled video may be placed on the covered
 * area of the part that shows. Only a worker that knows how gets such a job; other texts still go
 * to a worker from before.
 */
const OWNER = {
  email: 'owner92@example.com',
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
/** A worker as Sprint 91 left it. */
const S91 = [
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
];
const BAND = { x: 10, y: 80, w: 80, h: 12, mode: 'color', color: '#101010' } as const;

describe('Sprint 92: a text on the covered area of an assembly', () => {
  const clips = [{ assetId: NONE, covers: [BAND] }];
  it('is one more place for a text, and asks for a newer worker', () => {
    const ok = (position: unknown) =>
      assembleVideoSchema.safeParse({ clips, texts: [{ text: 'Mua ngay', position }] }).success;
    expect(ok('cover')).toBe(true);
    expect(ok('bottom')).toBe(true);
    expect(ok('band')).toBe(false);
    const on = (position: string) => ({
      ...assembleVideoSchema.parse({ clips, texts: [{ text: 'Mua ngay', position }] }),
      voiceVersion: null,
    });
    expect(jobFeatures('media.assemble', on('bottom'))).toEqual([
      'media.assemble.texts',
      'media.assemble.covers',
    ]);
    expect(jobFeatures('media.assemble', on('cover'))).toEqual([
      'media.assemble.texts',
      'media.assemble.covers',
      'media.assemble.text_on_cover',
    ]);
  });
});

describe('Sprint 92 (e2e): a text on the covered area goes to a worker that knows how', () => {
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
    old = await device('VIDEO-01', [...VIDEO_CAPS, ...S91]);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('keeps the job for a worker that can place a text on the covered area', async () => {
    const send = (position: string) =>
      http
        .post(A)
        .set(as())
        .send({
          clips: [{ assetId: ids.a, covers: [BAND] }, { assetId: ids.b }],
          texts: [{ text: 'Mua ngay', when: 'whole', position }],
        })
        .expect(202);
    const queued = (await send('cover')).body;
    expect(queued).toMatchObject({
      status: 'queued',
      waitingNote:
        'Worker cần cập nhật để đặt chữ lên vùng che của video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    expect(await claim(old.key)).toBeNull();
    // The same text at the bottom is work for the worker from before.
    const plain = (await send('bottom')).body;
    expect(plain.waitingNote).toBeNull();
    expect((await claim(old.key)).id).toBe(plain.id);
    const worker = await device('VIDEO-02', [
      ...VIDEO_CAPS,
      ...S91,
      'media.assemble.text_on_cover',
    ]);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input.texts).toEqual([
      { text: 'Mua ngay', when: 'whole', position: 'cover', seconds: 3 },
    ]);
  });
});
