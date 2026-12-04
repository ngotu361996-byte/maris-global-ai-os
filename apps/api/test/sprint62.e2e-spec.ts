import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ASSEMBLE_LIMITS, assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 62 (Media AI, the rest of skill vid.assemble): the parts of an assembled video may fade
 * into each other, and texts (a title, a call to act) may be printed on it. Workers from before
 * do not get such a job, and get a plain one without the new fields.
 */
const OWNER = {
  email: 'owner62@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Chuyển cảnh',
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

/** A job as a worker from before Sprint 103 sees it: without the opening and closing pictures. */
const withoutStills = <T extends { intro?: unknown; outro?: unknown }>({
  intro: _intro,
  outro: _outro,
  ...rest
}: T) => rest;

describe('Sprint 62: what an assembly may be asked', () => {
  const clips = [{ assetId: NONE }];
  it('joins the parts plainly and prints nothing unless asked', () => {
    const plain = assembleVideoSchema.parse({ clips });
    expect(plain.transition).toBe('none');
    expect(plain.texts).toEqual([]);
    const got = assembleVideoSchema.parse({
      clips,
      transition: 'fade',
      texts: [{ text: '  Mua ngay  ' }],
    });
    expect(got.texts).toEqual([
      { text: 'Mua ngay', when: 'start', position: 'bottom', seconds: 3 },
    ]);
    const ok = (extra: object) => assembleVideoSchema.safeParse({ clips, ...extra }).success;
    expect(ok({ transition: 'wipe' })).toBe(false);
    expect(ok({ texts: [{ text: '   ' }] })).toBe(false);
    expect(ok({ texts: [{ text: 'x'.repeat(ASSEMBLE_LIMITS.textMaxChars + 1) }] })).toBe(false);
    expect(ok({ texts: [{ text: 'a', seconds: 11 }] })).toBe(false);
    expect(ok({ texts: [{ text: 'a', colour: 'red' }] })).toBe(false);
    expect(ok({ texts: Array(ASSEMBLE_LIMITS.textsMax + 1).fill({ text: 'a' }) })).toBe(false);
    expect(ok({ texts: Array(ASSEMBLE_LIMITS.textsMax).fill({ text: 'a' }) })).toBe(true);
  });

  it('needs a worker that knows fades and texts, and hides the fields from one that does not', () => {
    const plain = assembleVideoSchema.parse({ clips });
    const full = assembleVideoSchema.parse({ clips, transition: 'fade', texts: [{ text: 'a' }] });
    expect(jobFeatures('media.assemble', plain)).toEqual([]);
    expect(jobFeatures('media.assemble', full)).toEqual([
      'media.assemble.transition',
      'media.assemble.texts',
    ]);
    expect(jobFeatures('media.assemble', { ...plain, texts: [{ text: 'a' }] })).toEqual([
      'media.assemble.texts',
    ]);
    const old = jobInputFor('media.assemble', plain, ['media.assemble']) as object;
    expect('transition' in old || 'texts' in old).toBe(false);
    // A worker from before Sprint 91 is not shown the parts' areas to hide.
    expect(old).toMatchObject({
      clips: plain.clips.map(({ covers: _covers, subtitleId: _subtitleId, ...c }) => c),
      preset: 'story',
    });
    const half = jobInputFor('media.assemble', plain, [
      'media.assemble',
      'media.assemble.texts',
    ]) as object;
    expect('texts' in half && !('transition' in half)).toBe(true);
    expect(
      jobInputFor('media.assemble', full, [
        'media.assemble',
        'media.assemble.transition',
        'media.assemble.texts',
        'media.assemble.voice',
        'media.assemble.voice_start',
        'media.assemble.covers',
        'media.assemble.subtitles',
        'media.assemble.text_color',
      ]),
    ).toEqual(withoutStills(full));
  });
});

describe('Sprint 62 (e2e): fades and texts go only to a worker that knows them', () => {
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
  const finish = (k: string, id: string) =>
    http
      .post(`/api/v1/agent/jobs/${id}/finish`)
      .set(agent(k))
      .send({ status: 'failed', errorCode: 'MEDIA_FAILED', errorMessage: 'Thử nghiệm' })
      .expect(200);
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
  const list = async () =>
    (await http.get(A).set(as()).expect(200)).body.assemblies as {
      id: string;
      status: string;
      transition: string;
      texts: number;
      waitingNote: string | null;
    }[];
  /** A worker as Sprint 61 left it: it assembles, and knows neither fades nor texts. */
  let old = { id: '', key: '' };
  const OLD = [...VIDEO_CAPS, 'media.assemble'];
  const NEW = [...OLD, 'media.assemble.transition', 'media.assemble.texts'];

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.b = await asset('Câu thử', 'b.mp4', mp4('b'));
    old = await device('VIDEO-01', OLD);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses a fade between parts too short to fade', async () => {
    const r = await http
      .post(A)
      .set(as())
      .send({
        clips: [{ assetId: ids.a }, { assetId: ids.b, startSec: 2, endSec: 2.8 }],
        transition: 'fade',
      })
      .expect(400);
    expect(r.body.error).toMatchObject({
      code: 'ASSEMBLE_PART_TOO_SHORT',
      message: 'Đoạn 2 cần dài ít nhất 1 giây để làm hiệu ứng chuyển cảnh',
    });
    // One part alone has nothing to fade into.
    const single = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.b, startSec: 2, endSec: 2.8 }], transition: 'fade' })
        .expect(202)
    ).body;
    await http.post(`${A}/${single.id}/cancel`).set(as()).expect(200);
    await http
      .post(A)
      .set(as())
      .send({ clips: [{ assetId: ids.a }], texts: [{ text: '' }] })
      .expect(400);
  });

  it('keeps a job with a fade and texts for a worker that knows them, and says why it waits', async () => {
    const texts = [
      { text: 'Cần câu mới về', when: 'start', position: 'top' },
      { text: 'Mua ngay hôm nay', when: 'end', seconds: 4 },
    ];
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }, { assetId: ids.b }], transition: 'fade', texts })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({
      status: 'queued',
      transition: 'fade',
      texts: 2,
      waitingNote:
        'Worker cần cập nhật để làm hiệu ứng chuyển cảnh cho video dựng, in chữ lên video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.',
    });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({
      jobId: queued.id,
      transition: 'fade',
      texts: ['Cần câu mới về', 'Mua ngay hôm nay'],
    });
    expect(await claim(old.key)).toBeNull();

    // A plain assembly still goes to the older worker, without the fields it does not know.
    const plain = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }] })
        .expect(202)
    ).body;
    expect(plain).toMatchObject({ transition: 'none', texts: 0, waitingNote: null });
    const taken = await claim(old.key);
    expect(taken.id).toBe(plain.id);
    expect('transition' in taken.input || 'texts' in taken.input).toBe(false);
    expect(taken.input.clips).toEqual([{ assetId: ids.a, startSec: 0, endSec: null }]);
    await finish(old.key, plain.id);

    // The updated worker takes the waiting one, with everything asked.
    const worker = await device('VIDEO-02', NEW);
    expect((await list()).find((x) => x.id === queued.id)!.waitingNote).toBeNull();
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).toMatchObject({
      transition: 'fade',
      texts: [
        { text: 'Cần câu mới về', when: 'start', position: 'top', seconds: 3 },
        { text: 'Mua ngay hôm nay', when: 'end', position: 'bottom', seconds: 4 },
      ],
    });
    await finish(worker.key, queued.id);
  });

  it('gives a job with texts only to a worker that prints texts', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], texts: [{ text: 'Chỉ có chữ' }] })
        .expect(202)
    ).body;
    // VIDEO-02 can do it, so nothing is said about waiting.
    expect(queued.waitingNote).toBeNull();
    expect(await claim(old.key)).toBeNull();
    const fades = await device('VIDEO-03', [...OLD, 'media.assemble.transition']);
    expect(await claim(fades.key)).toBeNull();
    await http.post(`${A}/${queued.id}/cancel`).set(as()).expect(200);
  });
});
