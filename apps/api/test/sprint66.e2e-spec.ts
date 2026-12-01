import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  ASSEMBLE_VARIANTS,
  assembleVariantsSchema,
  assemblyVariants,
  type AssemblyResponse,
} from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 66 (Media AI, skill vid.variants): several variants of one assembled video are queued at
 * once, to try as advertisements. A variant opens with another part, ends with another call to
 * action, or is read by another voice; every combination asked for is its own assembly.
 */
const OWNER = {
  email: 'owner66@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Biến thể',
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

const A1 = '00000000-0000-4000-8000-00000000000a';
const B1 = '00000000-0000-4000-8000-00000000000b';
const C1 = '00000000-0000-4000-8000-00000000000c';

describe('Sprint 66: the variants a request asks for', () => {
  const clips = [{ assetId: A1 }, { assetId: B1 }, { assetId: C1 }];
  const ask = (variants: object, extra: object = {}) =>
    assemblyVariants(assembleVariantsSchema.parse({ clips, ...extra, variants }));
  const order = (v: { video: { clips: { assetId: string }[] } }) =>
    v.video.clips.map((c) => c.assetId);

  it('makes one variant for every combination, each part asked for moved to the front', () => {
    const made = ask({ openings: [0, 2], endTexts: ['Mua ngay', 'Xem thêm'] });
    if (typeof made === 'string') throw new Error(made);
    expect(made).toHaveLength(4);
    expect(made.map(order)).toEqual([
      [A1, B1, C1],
      [A1, B1, C1],
      [C1, A1, B1],
      [C1, A1, B1],
    ]);
    expect(made.map((v) => v.video.texts)).toEqual(
      ['Mua ngay', 'Xem thêm', 'Mua ngay', 'Xem thêm'].map((text) => [
        { text, when: 'end', position: 'bottom', seconds: 3 },
      ]),
    );
    // Nothing else of the assembly changes.
    expect(made.every((v) => v.video.voiceItemId === null && v.voiceItemId === undefined)).toBe(
      true,
    );
  });

  it('puts a call to action in place of the text of the end, and leaves the others', () => {
    const texts = [
      { text: 'Cần câu mới', when: 'start', position: 'top', seconds: 2 },
      { text: 'Liên hệ', when: 'end', position: 'middle', seconds: 4 },
    ];
    const made = ask({ endTexts: ['Mua ngay', 'Giảm 20%'] }, { texts });
    if (typeof made === 'string') throw new Error(made);
    expect(made.map((v) => v.video.texts)).toEqual(
      ['Mua ngay', 'Giảm 20%'].map((text) => [texts[0], { ...texts[1], text }]),
    );
  });

  it('changes the voice, also to none, and counts a value given twice once', () => {
    const made = ask({ voiceItemIds: [A1, null, A1] }, { voiceItemId: B1 });
    if (typeof made === 'string') throw new Error(made);
    expect(made.map((v) => v.video.voiceItemId)).toEqual([A1, null]);
  });

  it('says why a request makes no variants', () => {
    expect(ask({})).toContain('ít nhất hai');
    expect(ask({ openings: [1] })).toContain('ít nhất hai');
    expect(ask({ openings: [0, 3] })).toBe('Không có đoạn 4 để làm cảnh mở đầu.');
    expect(ask({ openings: [0, 1, 2], endTexts: ['a', 'b', 'c'] })).toContain(
      `9 biến thể, nhiều hơn mức tối đa ${ASSEMBLE_VARIANTS.max}`,
    );
    const full = ['x', 'y', 'z'].map((text) => ({ text, when: 'start' }));
    expect(ask({ endTexts: ['a', 'b'] }, { texts: full })).toContain('không còn chỗ');
    const bad = (variants: object) => assembleVariantsSchema.safeParse({ clips, variants }).success;
    expect(bad({ openings: [-1, 0] })).toBe(false);
    expect(bad({ endTexts: ['', 'a'] })).toBe(false);
    expect(bad({ lengths: [5, 10] })).toBe(false);
    expect(assembleVariantsSchema.safeParse({ clips }).success).toBe(false);
  });
});

describe('Sprint 66 (e2e): variants of an assembly are queued together', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const ids = { a: '', b: '', c: '', v1: '', v2: '' };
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
  const V = `${A}/variants`;
  const CAPS = [
    ...VIDEO_CAPS,
    'media.assemble',
    'media.assemble.transition',
    'media.assemble.texts',
    'media.assemble.voice',
  ];
  let worker = { id: '', key: '' };
  const jobs = async () =>
    (await db`SELECT count(*)::int AS n FROM infra.worker_jobs`)[0]!.n as number;

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await asset('Mở hộp', 'a.mp4', mp4('a'));
    ids.b = await asset('Câu thử', 'b.mp4', mp4('b'));
    ids.c = await asset('Cá cắn câu', 'c.mp4', mp4('c'));
    for (const k of ['v1', 'v2'] as const) {
      ids[k] = await item(`Giọng ${k}`, 'audio');
      await upload(`${C}/items/${ids[k]}/versions/upload`, 'giong.mp3', MP3).expect(201);
    }
    worker = await device('VIDEO-01', CAPS);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('needs the right to manage content', async () => {
    await http
      .post(V)
      .send({ clips: [{ assetId: ids.a }], variants: {} })
      .expect(401);
  });

  it('queues nothing when the request makes no variants or one of them cannot be made', async () => {
    const clips = [{ assetId: ids.a }, { assetId: ids.b }];
    const none = await http
      .post(V)
      .set(as())
      .send({ clips, variants: { openings: [0] } })
      .expect(400);
    expect(none.body.error.code).toBe('ASSEMBLE_VARIANTS_INVALID');
    // The second voice is a video item: no variant is queued, not even the first.
    const video = await item('Một video', 'video');
    await upload(`${C}/items/${video}/versions/upload`, 'v.mp4', mp4('v')).expect(201);
    const bad = await http
      .post(V)
      .set(as())
      .send({ clips, variants: { voiceItemIds: [ids.v1, video] } })
      .expect(400);
    expect(bad.body.error.code).toBe('MEDIA_VOICE_INVALID');
    // With a fade every part must be long enough, wherever a variant puts it.
    const short = await http
      .post(V)
      .set(as())
      .send({
        clips: [{ assetId: ids.a }, { assetId: ids.b, startSec: 0, endSec: 0.6 }],
        transition: 'fade',
        variants: { openings: [0, 1] },
      })
      .expect(400);
    expect(short.body.error.code).toBe('ASSEMBLE_PART_TOO_SHORT');
    expect(await jobs()).toBe(0);
  });

  it('queues every combination as its own assembly, named and audited as a variant', async () => {
    const made = (
      await http
        .post(V)
        .set(as())
        .send({
          clips: [{ assetId: ids.a }, { assetId: ids.b }, { assetId: ids.c }],
          title: 'Quảng cáo cần câu',
          variants: { openings: [0, 2], voiceItemIds: [ids.v1, ids.v2] },
        })
        .expect(202)
    ).body.assemblies as AssemblyResponse[];
    expect(made.map((m) => m.title)).toEqual(
      [1, 2, 3, 4].map((n) => `Dựng video: Quảng cáo cần câu · Biến thể ${n}`),
    );
    expect(made.map((m) => m.clips.map((c) => c.title))).toEqual([
      ['Mở hộp', 'Câu thử', 'Cá cắn câu'],
      ['Mở hộp', 'Câu thử', 'Cá cắn câu'],
      ['Cá cắn câu', 'Mở hộp', 'Câu thử'],
      ['Cá cắn câu', 'Mở hộp', 'Câu thử'],
    ]);
    expect(made.map((m) => m.voiceItemId)).toEqual([ids.v1, ids.v2, ids.v1, ids.v2]);
    expect(await jobs()).toBe(4);
    const audits = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY (metadata->>'variant')::int`;
    expect(audits.map((a) => a.metadata)).toMatchObject([
      { variant: 1, variants: 4, opening: 1, endText: null, voiceItemId: ids.v1 },
      { variant: 2, variants: 4, opening: 1, voiceItemId: ids.v2 },
      { variant: 3, variants: 4, opening: 3, voiceItemId: ids.v1 },
      { variant: 4, variants: 4, opening: 3, voiceItemId: ids.v2 },
    ]);
    // They are ordinary assemblies: listed, and taken by a worker one at a time.
    const listed = (await http.get(A).set(as()).expect(200)).body.assemblies;
    expect(listed).toHaveLength(4);
    const job = await claim(worker.key);
    expect(made.map((m) => m.id)).toContain(job.id);
    expect(job.input.title).toMatch(/^Quảng cáo cần câu · Biến thể \d$/);
  });

  it('names the variants after the first part when the assembly has no name', async () => {
    const made = (
      await http
        .post(V)
        .set(as())
        .send({
          clips: [{ assetId: ids.b }, { assetId: ids.a }],
          variants: { endTexts: ['Mua ngay', 'Xem thêm'] },
        })
        .expect(202)
    ).body.assemblies as AssemblyResponse[];
    expect(made.map((m) => m.title)).toEqual([
      'Dựng video: Câu thử · Biến thể 1',
      'Dựng video: Câu thử · Biến thể 2',
    ]);
    expect(made.every((m) => m.texts === 1)).toBe(true);
  });
});
