import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { assembleVideoSchema, jobFeatures, jobInputFor } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 94 (Media AI, video assembly): the texts and subtitles printed on an assembled video may
 * have another colour than white with a black outline. Only a worker that knows how gets a job
 * that prints in another colour; a job that keeps the usual colours goes to any worker as before.
 */
const OWNER = {
  email: 'owner94@example.com',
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
/** A worker as Sprint 93 left it. */
const S93 = [
  'media.assemble',
  'media.assemble.transition',
  'media.assemble.texts',
  'media.assemble.voice',
  'media.assemble.voice_start',
  'media.assemble.covers',
  'media.assemble.text_on_cover',
  'media.assemble.subtitles',
];
const TEXT = { text: 'Mua ngay', when: 'end', position: 'bottom', seconds: 3 } as const;
const NOTE =
  'Worker cần cập nhật để đổi màu chữ trên video dựng. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.';

/** A job as a worker from before Sprint 103 sees it: without the opening and closing pictures. */
const withoutStills = <T extends { intro?: unknown; outro?: unknown }>({
  intro: _intro,
  outro: _outro,
  ...rest
}: T) => rest;

describe('Sprint 94: the colour of the text on an assembled video', () => {
  const made = (more: Record<string, unknown>) => ({
    ...assembleVideoSchema.parse({ clips: [{ assetId: NONE }], ...more }),
    voiceVersion: null,
  });

  it('is white on black unless asked, written one way, and refused when not a colour', () => {
    expect(made({})).toMatchObject({ textColor: '#ffffff', textOutline: '#000000' });
    expect(made({ textColor: '#FFD400', textOutline: '#1A2B3C' })).toMatchObject({
      textColor: '#ffd400',
      textOutline: '#1a2b3c',
    });
    for (const bad of ['red', '#fff', '#12345g', 'ffd400', '', 7])
      expect(
        assembleVideoSchema.safeParse({ clips: [{ assetId: NONE }], textColor: bad }).success,
      ).toBe(false);
    expect(
      assembleVideoSchema.safeParse({ clips: [{ assetId: NONE }], textOutline: '#12' }).success,
    ).toBe(false);
  });

  it('asks for a newer worker only when something is printed in another colour', () => {
    // Nothing printed: the colour changes nothing, so any worker will do.
    expect(jobFeatures('media.assemble', made({ textColor: '#ffd400' }))).toEqual([]);
    // Printed in the usual colours, however they were written.
    expect(jobFeatures('media.assemble', made({ texts: [TEXT], textColor: '#FFFFFF' }))).toEqual([
      'media.assemble.texts',
    ]);
    expect(jobFeatures('media.assemble', made({ texts: [TEXT], textColor: '#ffd400' }))).toEqual([
      'media.assemble.texts',
      'media.assemble.text_color',
    ]);
    expect(
      jobFeatures('media.assemble', made({ texts: [TEXT], textOutline: '#202020' })),
    ).toContain('media.assemble.text_color');
    // Subtitles of a part are printed text too.
    expect(
      jobFeatures(
        'media.assemble',
        made({ clips: [{ assetId: NONE, subtitleId: NONE }], textColor: '#ffd400' }),
      ),
    ).toEqual(['media.assemble.subtitles', 'media.assemble.text_color']);
  });

  it('does not show the colours to a worker from before, and shows them to one that knows', () => {
    const plain = made({ texts: [TEXT] });
    const old = jobInputFor('media.assemble', plain, S93);
    expect(old).not.toHaveProperty('textColor');
    expect(old).not.toHaveProperty('textOutline');
    expect(old).toMatchObject({ texts: [TEXT] });
    const yellow = made({ texts: [TEXT], textColor: '#ffd400' });
    expect(jobInputFor('media.assemble', yellow, [...S93, 'media.assemble.text_color'])).toEqual(
      withoutStills(yellow),
    );
  });
});

describe('Sprint 94 (e2e): coloured text goes to a worker that knows how', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '' };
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
    old = await device('VIDEO-01', [...VIDEO_CAPS, ...S93]);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses what is not a colour, and queues nothing', async () => {
    await http
      .post(A)
      .set(as())
      .send({ clips: [{ assetId: ids.a }], texts: [TEXT], textColor: 'vàng' })
      .expect(400);
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('gives a job in the usual colours to a worker from before, without the new fields', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({ clips: [{ assetId: ids.a }], texts: [TEXT] })
        .expect(202)
    ).body;
    expect(queued.waitingNote ?? null).toBeNull();
    const job = await claim(old.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).not.toHaveProperty('textColor');
    expect(job.input).not.toHaveProperty('textOutline');
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(old.key))
      .send({ status: 'failed', errorCode: 'TEST_DONE', errorMessage: 'thử xong' })
      .expect(200);
  });

  it('keeps a job in another colour for a worker that knows how', async () => {
    const queued = (
      await http
        .post(A)
        .set(as())
        .send({
          clips: [{ assetId: ids.a }],
          texts: [TEXT],
          textColor: '#FFD400',
          textOutline: '#202020',
        })
        .expect(202)
    ).body;
    expect(queued).toMatchObject({ status: 'queued', waitingNote: NOTE });
    expect(await claim(old.key)).toBeNull();
    const worker = await device('VIDEO-02', [...VIDEO_CAPS, ...S93, 'media.assemble.text_color']);
    const job = await claim(worker.key);
    expect(job.id).toBe(queued.id);
    expect(job.input).toMatchObject({ textColor: '#ffd400', textOutline: '#202020' });
  });
});
