import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { fitLine, parseAssemblyScript, scriptSlots } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 109 (Media AI): the voice of an assembly made from several videos. AI writes one line for
 * each part from the descriptions of the scenes it shows, as long as the part lasts in the
 * assembled video; a person reads the lines over and one voice reads each at its time.
 */
const OWNER = {
  email: 'owner109@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Lời đọc',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
const CAPS = ['diagnostics', 'media.video', 'media.analyze'];
const beat = {
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities: CAPS,
};
const RESULT = {
  durationSec: 18.34,
  scenes: [
    { start: 0, end: 4 },
    { start: 4, end: 9.04 },
    { start: 9.04, end: 9.34 },
    { start: 9.34, end: 15.34 },
    { start: 15.34, end: 18.34 },
  ],
  sheet: { cols: 5, rows: 1, cellW: 320, cellH: 180 },
};
const NOTES = {
  scenes: [
    'Một người cầm cần câu bên hồ',
    'Cận cảnh máy câu màu đen',
    'Khung hình bị nhòe',
    'Con cá được kéo lên bờ',
    'Người câu giơ con cá và cười',
  ],
  summary: 'Video giới thiệu cần câu bên hồ.',
};

describe('Sprint 109: where each line goes and how long it may be', () => {
  it('places each part after the opening picture, less the fade at each join', () => {
    expect(scriptSlots([4, 1, 6], 2, 0.5, 'vi')).toEqual([
      { part: 0, startSec: 1.7, endSec: 5.3, maxChars: 43 },
      { part: 1, startSec: 5.2, endSec: 5.8, maxChars: 0 },
      { part: 2, startSec: 5.7, endSec: 11.3, maxChars: 71 },
    ]);
  });

  it('lays parts end to end without a fade, with fewer characters in slower languages', () => {
    expect(scriptSlots([3, 2.5], 0, 0, 'zh')).toEqual([
      { part: 0, startSec: 0.2, endSec: 2.8, maxChars: 11 },
      { part: 1, startSec: 3.2, endSec: 5.3, maxChars: 9 },
    ]);
    expect(scriptSlots([300], 0, 0, 'vi')[0]!.maxChars).toBe(400);
  });

  it('cuts a line too long at a space and tidies it', () => {
    expect(fitLine('Máy câu  bền, giá rẻ cho người mới', 20)).toBe('Máy câu bền, giá rẻ');
    expect(fitLine('abcdefghijklmnop', 5)).toBe('abcde');
    expect(fitLine(' Ngắn \n gọn ', 20)).toBe('Ngắn gọn');
    expect(fitLine('Có chữ', 0)).toBe('');
  });

  it('takes one line per part from the answer and refuses an answer it cannot use', () => {
    const slots = scriptSlots([4, 1, 6], 0, 0, 'vi');
    expect(
      parseAssemblyScript(
        'Đây:\n```json\n{"lines": ["Câu đầu", "Bỏ vì đoạn ngắn", "Câu cuối"]}\n```',
        slots,
      ),
    ).toEqual(['Câu đầu', '', 'Câu cuối']);
    expect(parseAssemblyScript('{"lines": ["Chỉ một"]}', slots)).toEqual(['Chỉ một', '', '']);
    expect(() => parseAssemblyScript('Xin chào', slots)).toThrow('không trả lời bằng JSON');
    expect(() => parseAssemblyScript('{"lines": [}', slots)).toThrow('không đọc được');
    expect(() => parseAssemblyScript('{"text": "x"}', slots)).toThrow('danh sách lời đọc');
    expect(() => parseAssemblyScript('{"lines": ["", 3]}', slots)).toThrow('không viết được');
  });
});

describe('Sprint 109 (e2e): AI writes the voice of an assembly and a voice reads it', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let key = '';
  const ids = { a: '', b: '', fresh: '', banned: '' };
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = () => ({ 'X-Maris-Device': key });
  const C = '/api/v1/content';
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const speeches = () => fake.requests.filter((r) => r.path.endsWith('/audio/speech'));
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
  const video = async (title: string, tag: string) =>
    (await upload(`${C}/assets/upload?rightsStatus=owned&title=${title}`, `${tag}.mp4`, mp4(tag)))
      .body.id as string;
  /** Splits a video into the five scenes, as a Media Worker would. */
  const analysed = async (assetId: string) => {
    const queued = (await http.post(`${C}/assets/${assetId}/analyze`).set(as()).send({}).expect(202))
      .body;
    const job = (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent())
        .send({ capabilities: CAPS })
        .expect(200)
    ).body.job;
    expect(job.id).toBe(queued.id);
    await upload(
      `/api/v1/agent/jobs/${job.id}/outputs?preset=scenes`,
      'scenes.png',
      Buffer.concat([PNG, Buffer.from(job.id)]),
      agent(),
    ).expect(201);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent())
      .send({ status: 'completed', result: RESULT })
      .expect(200);
  };
  const script = (body: object) => http.post(`${C}/assemble/script`).set(as()).send(body);
  const voice = (body: object) => http.post(`${C}/assemble/voice`).set(as()).send(body);

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await video('Máy câu A', 'a');
    ids.b = await video('Máy câu B', 'b');
    ids.fresh = await video('Chưa chia cảnh', 'c');
    ids.banned = await video('Video cấm', 'd');
    await http
      .patch(`${C}/assets/${ids.banned}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'VIDEO-01', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'VIDEO-01' } })
        .expect(200)
    ).body.token;
    await http.post('/api/v1/agent/heartbeat').set(agent()).send(beat).expect(200);
    await analysed(ids.a);
    await analysed(ids.b);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs parts it can measure, described scenes or a goal, and an AI provider', async () => {
    await http.post(`${C}/assemble/script`).send({ parts: [{ assetId: ids.a }] }).expect(401);
    await script({ parts: [] }).expect(400);
    await script({ parts: [{ assetId: ids.a }], other: 1 }).expect(400);
    await script({ parts: [{ assetId: ids.a }], language: 'xx' }).expect(400);
    await script({ parts: [{ assetId: '00000000-0000-4000-8000-000000000001' }] }).expect(404);
    expect(
      (await script({ parts: [{ assetId: ids.banned, endSec: 5 }] }).expect(400)).body.error.code,
    ).toBe('MEDIA_RIGHTS_RESTRICTED');
    // A video not split yet has no length: the part needs its end typed.
    expect((await script({ parts: [{ assetId: ids.fresh }] }).expect(400)).body.error.code).toBe(
      'SCRIPT_PART_LENGTH',
    );
    expect(
      (await script({ parts: [{ assetId: ids.a, startSec: 5, endSec: 3 }] }).expect(400)).body
        .error.code,
    ).toBe('SCRIPT_PART_LENGTH');
    // Nothing described and no goal: nothing to write from.
    expect((await script({ parts: [{ assetId: ids.a }] }).expect(400)).body.error.code).toBe(
      'SCENES_NOT_DESCRIBED',
    );
    expect(
      (await script({ parts: [{ assetId: ids.a }], goal: 'bán máy câu' }).expect(409)).body.error
        .code,
    ).toBe('NO_PROVIDER');
    expect(chats()).toHaveLength(0);
  });

  it('writes one line per part from the scenes each part shows, sized to the part', async () => {
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-109' })
        .expect(201)
    ).body.reference;
    await http
      .post('/api/v1/ai/providers')
      .set(as())
      .send({
        name: 'A',
        kind: 'openai',
        baseUrl: `${fake.baseUrl}/a`,
        secretRef,
        defaultModel: 'fake-large',
      })
      .expect(201);
    fake.reply = () => JSON.stringify(NOTES);
    await http.post(`${C}/assets/${ids.a}/analyze/describe`).set(as()).send({}).expect(201);

    const long = 'Máy câu này ' + 'rất bền và nhẹ '.repeat(20);
    fake.reply = () => JSON.stringify({ lines: ['Mở đầu thật cuốn hút', long] });
    const r = (
      await script({
        parts: [
          { assetId: ids.a, endSec: 9.04 },
          { assetId: ids.b, startSec: 9.34 },
        ],
        fade: true,
        goal: 'bán máy câu cho người mới',
      }).expect(200)
    ).body;
    // 9.04 s and 9 s, joined by a fade of 0.5 s.
    expect(r.lines).toEqual([
      { part: 0, startSec: 0.2, endSec: 8.8, maxChars: 113, text: 'Mở đầu thật cuốn hút' },
      expect.objectContaining({ part: 1, startSec: 8.7, endSec: 17.3, maxChars: 113 }),
    ]);
    expect(r.lines[1].text.length).toBeLessThanOrEqual(113);
    expect(long.startsWith(r.lines[1].text)).toBe(true);
    expect(r).toMatchObject({ language: 'vi', model: 'fake-large' });

    const asked = chats().at(-1)!.body.messages.at(-1).content as string;
    expect(asked).toContain('Đoạn 1 (0.2–8.8 giây, tối đa 113 ký tự) từ video “Máy câu A”');
    expect(asked).toContain('Một người cầm cần câu bên hồ / Cận cảnh máy câu màu đen');
    expect(asked).not.toContain('Khung hình bị nhòe');
    expect(asked).toContain('Đoạn 2 (8.7–17.3 giây, tối đa 113 ký tự) từ video “Máy câu B”: không có mô tả cảnh');
    expect(asked).toContain('Mục tiêu của video: bán máy câu cho người mới');

    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.assembly.scripted' AND tenant_id = ${tenantId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ parts: 2, language: 'vi', model: 'fake-large' });
  });

  it('says so when the AI answer cannot be read', async () => {
    fake.reply = () => 'Xin chào';
    const r = await script({ parts: [{ assetId: ids.a }] }).expect(502);
    expect(r.body.error.code).toBe('SCRIPT_AI_UNREADABLE');
    fake.reply = undefined;
  });

  it('reads the lines with one voice into an audio item whose sources are the videos', async () => {
    await voice({ lines: [] }).expect(400);
    await voice({ lines: [{ startSec: 0, endSec: 2, text: '' }] }).expect(400);
    await voice({
      lines: [
        { startSec: 5, endSec: 7, text: 'Sau' },
        { startSec: 0, endSec: 2, text: 'Trước' },
      ],
    }).expect(400);
    await voice({
      lines: [{ startSec: 0, endSec: 2, text: 'Hello' }],
      language: 'en',
      voice: 'azure-hoaimy',
    }).expect(400);
    expect(
      (
        await voice({
          lines: [{ startSec: 0, endSec: 2, text: 'Chào' }],
          sourceAssetIds: [ids.banned],
        }).expect(400)
      ).body.error.code,
    ).toBe('DUB_SOURCE_BLOCKED');

    const before = speeches().length;
    const r = (
      await voice({
        lines: [
          { startSec: 0.2, endSec: 8.8, text: 'Mở đầu thật cuốn hút' },
          { startSec: 8.8, endSec: 8.9, text: '' },
          { startSec: 8.7, endSec: 17.3, text: 'Máy câu này rất bền' },
        ],
        voice: 'nova',
        sourceAssetIds: [ids.a, ids.b, ids.a],
      }).expect(201)
    ).body;
    expect(r).toMatchObject({ voice: 'nova', lines: 2 });
    expect(speeches().length - before).toBe(2);
    const [item] = await db`
      SELECT title, tags, status FROM content.items WHERE id = ${r.itemId}`;
    expect(item!.tags).toEqual(expect.arrayContaining(['nova', 'assembly-voice']));
    expect(item!.status).toBe('draft');
    expect(item!.title).toContain('Lời đọc video dựng');
    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.assembly_voice.created' AND target_id = ${r.itemId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata.sourceAssetIds).toEqual([ids.a, ids.b]);
  });
});
