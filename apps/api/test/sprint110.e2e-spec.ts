import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  claimJobSchema,
  heartbeatSchema,
  WORKER_FEATURES,
  WORKER_JOB_KINDS,
  jobFeatures,
  jobInputFor,
  parseStoryboard,
  storyboardCuts,
  storyboardPrompt,
} from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 110 (Media AI): AI dựng video, script first. From the described scenes of several videos,
 * AI writes the lines and picks the scenes of each; each line is read first and its scenes are cut
 * to the time it takes, and the line is printed over its parts.
 */
const OWNER = {
  email: 'owner110@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Dựng theo lời',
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

describe('Sprint 110: the script, its scenes and the cuts', () => {
  const A = '00000000-0000-4000-8000-00000000000a';
  const B = '00000000-0000-4000-8000-00000000000b';

  it("cuts each line's scenes to the time it takes to read, by their length", () => {
    const r = storyboardCuts(
      [
        {
          text: 'Câu một',
          scenes: [
            { assetId: A, startSec: 0, endSec: 4 },
            { assetId: B, startSec: 10, endSec: 12 },
          ],
        },
        { text: 'Câu hai', scenes: [{ assetId: A, startSec: 4, endSec: 5 }] },
      ],
      [3, 2],
      { [A]: 20 },
    );
    expect(r.clips).toEqual([
      { assetId: A, startSec: 0, endSec: 2.23, line: 0, caption: 'Câu một' },
      { assetId: B, startSec: 10, endSec: 11.12, line: 0, caption: 'Câu một' },
      // Read longer than the scene: the part runs on into what follows it, more at the end.
      { assetId: A, startSec: 4, endSec: 6.95, line: 1, caption: 'Câu hai' },
    ]);
    expect(r.times).toEqual([
      { start: 0.15, end: 3.15 },
      { start: 3.5, end: 5.5 },
    ]);
    expect(r.totalSec).toBe(6.3);
  });

  it("stops at the scene when the video's length is unknown, and drops a slice too short", () => {
    expect(
      storyboardCuts([{ text: 'x', scenes: [{ assetId: A, startSec: 0, endSec: 1 }] }], [3], {})
        .clips,
    ).toEqual([{ assetId: A, startSec: 0, endSec: 1, line: 0, caption: 'x' }]);
    expect(
      storyboardCuts(
        [
          {
            text: 'x',
            scenes: [
              { assetId: A, startSec: 0, endSec: 10 },
              { assetId: B, startSec: 0, endSec: 0.6 },
            ],
          },
        ],
        [1],
        {},
      ).clips,
    ).toEqual([{ assetId: A, startSec: 0, endSec: 1.95, line: 0, caption: 'x' }]);
  });

  it('asks for a script of about the length wanted, with every scene numbered', () => {
    const p = storyboardPrompt(
      [{ title: 'Máy câu A' }, { title: 'Máy câu B' }],
      [
        {
          ref: 0,
          video: 0,
          assetId: A,
          scene: 0,
          start: 0,
          end: 4,
          note: 'Cầm cần',
          level: 'clean',
        },
        {
          ref: 1,
          video: 1,
          assetId: B,
          scene: 2,
          start: 5,
          end: 7.04,
          note: 'Máy câu',
          level: null,
        },
      ],
      'bán máy câu',
      30,
      'vi',
    );
    expect(p).toContain('Video dài khoảng 30 giây: khoảng 6 câu, tổng cộng khoảng 420 ký tự');
    expect(p).toContain('video 1 “Máy câu A”; video 2 “Máy câu B”');
    expect(p).toContain('Cảnh 1 (video 1, 4 giây, Sạch): Cầm cần');
    expect(p).toContain('Cảnh 2 (video 2, 2 giây): Máy câu');
    expect(p).toContain('Mục tiêu của video: bán máy câu');
  });

  it('reads the lines and their scenes, leaving out what it cannot use', () => {
    expect(
      parseStoryboard(
        'Đây:\n{"lines": [{"text": " Mở  đầu ", "scenes": [2, 2, 9, 1]}, {"text": "Không cảnh", "scenes": [2]}, {"text": "", "scenes": [3]}, {"text": "Kết", "scenes": [3, 4, 5, 6]}]}',
        6,
      ),
    ).toEqual([
      { text: 'Mở đầu', scenes: [1, 0] },
      { text: 'Kết', scenes: [2, 3, 4] },
    ]);
    // More than 12 scenes in all: the later lines give theirs up, keeping one.
    const many = parseStoryboard(
      JSON.stringify({
        lines: Array.from({ length: 6 }, (_, i) => ({
          text: `Câu ${i + 1}`,
          scenes: [i * 3 + 1, i * 3 + 2, i * 3 + 3],
        })),
      }),
      30,
    );
    expect(many.map((l) => l.scenes.length)).toEqual([3, 3, 3, 1, 1, 1]);
    expect(() => parseStoryboard('Xin chào', 6)).toThrow('không trả lời bằng JSON');
    expect(() => parseStoryboard('{"lines": [}', 6)).toThrow('không đọc được');
    expect(() => parseStoryboard('{"x": 1}', 6)).toThrow('danh sách câu');
    expect(() => parseStoryboard('{"lines": [{"text": "a", "scenes": [7]}]}', 6)).toThrow(
      'không viết được câu nào',
    );
  });

  it('needs a worker that prints the lines over the parts', () => {
    const input = {
      clips: [
        { assetId: A, startSec: 0, endSec: 2, caption: 'Câu một' },
        { assetId: B, startSec: 0, endSec: 2, caption: null },
      ],
    };
    expect(jobFeatures('media.assemble', input)).toContain('media.assemble.captions');
    expect(jobFeatures('media.assemble', { clips: [{ assetId: A, caption: ' ' }] })).not.toContain(
      'media.assemble.captions',
    );
    const older = jobInputFor('media.assemble', input, ['media.assemble.covers']) as {
      clips: object[];
    };
    expect(older.clips[0]).not.toHaveProperty('caption');
  });
});

describe('Sprint 110: a worker that knows every job kind and feature', () => {
  it('may report them all in its heartbeat and when it asks for a job', () => {
    // A worker with 33 was refused when at most 32 were allowed.
    const all = [...WORKER_JOB_KINDS, ...WORKER_FEATURES];
    expect(
      heartbeatSchema.safeParse({
        cpuPct: null,
        ramUsedMb: null,
        ramTotalMb: null,
        diskUsedGb: null,
        diskTotalGb: null,
        capabilities: all,
      }).success,
    ).toBe(true);
    expect(claimJobSchema.safeParse({ capabilities: all }).success).toBe(true);
  });
});

describe('Sprint 110 (e2e): AI dựng video from a folder of videos', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let key = '';
  const ids = { a: '', b: '', fresh: '' };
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
  const analysed = async (assetId: string) => {
    const queued = (
      await http.post(`${C}/assets/${assetId}/analyze`).set(as()).send({}).expect(202)
    ).body;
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
  const board = (body: object) => http.post(`${C}/assemble/storyboard`).set(as()).send(body);
  const voice = (body: object) => http.post(`${C}/assemble/storyboard/voice`).set(as()).send(body);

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
    await http
      .post('/api/v1/agent/heartbeat')
      .set(agent())
      .send({ ...beat, capabilities: [...CAPS, ...WORKER_FEATURES] })
      .expect(200);
    await http.post('/api/v1/agent/heartbeat').set(agent()).send(beat).expect(200);
    await analysed(ids.a);
    await analysed(ids.b);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs videos with described scenes and an AI provider', async () => {
    await http
      .post(`${C}/assemble/storyboard`)
      .send({ assetIds: [ids.a] })
      .expect(401);
    await board({ assetIds: [] }).expect(400);
    await board({ assetIds: [ids.a], targetSec: 5 }).expect(400);
    await board({ assetIds: [ids.a], other: 1 }).expect(400);
    await board({ assetIds: ['00000000-0000-4000-8000-000000000001'] }).expect(404);
    expect((await board({ assetIds: [ids.a, ids.fresh] }).expect(400)).body.error.code).toBe(
      'SCENES_NOT_DESCRIBED',
    );
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-110' })
        .expect(201)
    ).body.reference;
    const provider = (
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
        .expect(201)
    ).body;
    fake.reply = () => JSON.stringify(NOTES);
    await http.post(`${C}/assets/${ids.a}/analyze/describe`).set(as()).send({}).expect(201);
    await http
      .patch(`/api/v1/ai/providers/${provider.id}`)
      .set(as())
      .send({ enabled: false })
      .expect(200);
    expect((await board({ assetIds: [ids.a] }).expect(409)).body.error.code).toBe('NO_PROVIDER');
    await http
      .patch(`/api/v1/ai/providers/${provider.id}`)
      .set(as())
      .send({ enabled: true })
      .expect(200);
  });

  it('writes the lines and picks their scenes from every ready video', async () => {
    const before = chats().length;
    fake.reply = () =>
      JSON.stringify({
        lines: [
          { text: 'Cá lên bờ chỉ sau vài giây', scenes: [3] },
          { text: 'Máy câu đen chắc tay', scenes: [2, 1] },
          { text: 'Cảnh không có', scenes: [9] },
        ],
      });
    const r = (
      await board({
        assetIds: [ids.a, ids.b, ids.fresh],
        goal: 'bán máy câu',
        targetSec: 20,
      }).expect(200)
    ).body;
    // The blurred scene (0.3 s) is too short to show; the others are numbered from 1 for the AI.
    expect(r.scenes.map((s: { scene: number }) => s.scene)).toEqual([0, 1, 3, 4]);
    expect(r.scenes[0]).toEqual({
      ref: 0,
      assetId: ids.a,
      scene: 0,
      start: 0,
      end: 4,
      note: 'Một người cầm cần câu bên hồ',
      level: null,
    });
    expect(r.lines).toEqual([
      { text: 'Cá lên bờ chỉ sau vài giây', scenes: [2] },
      { text: 'Máy câu đen chắc tay', scenes: [1, 0] },
    ]);
    expect(
      r.skipped.map((v: { assetId: string; reason: string }) => [v.assetId, v.reason]),
    ).toEqual([
      [ids.b, 'các cảnh chưa được AI mô tả'],
      [ids.fresh, 'chưa chia cảnh xong'],
    ]);
    expect(chats().length - before).toBe(1);
    const asked = chats().at(-1)!.body.messages.at(-1).content as string;
    expect(asked).toContain('Cảnh 2 (video 1, 5 giây): Cận cảnh máy câu màu đen');
    expect(asked).not.toContain('Khung hình bị nhòe');
    expect(asked).toContain('Video dài khoảng 20 giây');
    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.storyboard.drafted' AND tenant_id = ${tenantId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ lines: 2, scenes: 4, targetSec: 20 });

    fake.reply = () => 'Không biết';
    expect((await board({ assetIds: [ids.a] }).expect(502)).body.error.code).toBe(
      'STORYBOARD_AI_UNREADABLE',
    );
    fake.reply = undefined;
  });

  it('reads each line, then cuts its scenes to the time it took', async () => {
    await voice({ lines: [] }).expect(400);
    await voice({ lines: [{ text: 'x', scenes: [] }] }).expect(400);
    await voice({
      lines: [{ text: 'x', scenes: [{ assetId: ids.a, startSec: 5, endSec: 3 }] }],
    }).expect(400);
    await voice({
      lines: [{ text: 'Hello', scenes: [{ assetId: ids.a, startSec: 0, endSec: 3 }] }],
      language: 'en',
      voice: 'azure-hoaimy',
    }).expect(400);
    await voice({
      lines: Array.from({ length: 5 }, () => ({
        text: 'x',
        scenes: [
          { assetId: ids.a, startSec: 0, endSec: 1 },
          { assetId: ids.a, startSec: 1, endSec: 2 },
          { assetId: ids.a, startSec: 2, endSec: 3 },
        ],
      })),
    }).expect(400);

    const before = speeches().length;
    const r = (
      await voice({
        lines: [
          { text: 'Máy câu bền và nhẹ', scenes: [{ assetId: ids.a, startSec: 4, endSec: 9.04 }] },
          {
            text: 'Mua ngay hôm nay',
            scenes: [
              { assetId: ids.a, startSec: 15.34, endSec: 18.34 },
              { assetId: ids.b, startSec: 0, endSec: 4 },
            ],
          },
        ],
        voice: 'nova',
      }).expect(201)
    ).body;
    expect(speeches().length - before).toBe(2);
    expect(r).toMatchObject({ voice: 'nova', lines: 2, late: 0 });
    // Read as one narration: each line knows the one before it and whether more follows.
    const said = (text: string) =>
      speeches()
        .slice(-2)
        .find((q) => q.body.input === text)!.body.instructions as string;
    const asked = [said('Máy câu bền và nhẹ'), said('Mua ngay hôm nay')];
    expect(asked[0]).toContain('liền một mạch');
    expect(asked[0]).toContain('câu 1/2');
    expect(asked[0]).toContain('Còn câu tiếp theo');
    expect(asked[1]).toContain('Câu ngay trước là: “Máy câu bền và nhẹ”');
    expect(asked[1]).toContain('câu kết');
    // 18 letters take 0.9 s: 0.15 s before, 0.2 s after.
    expect(r.clips).toHaveLength(3);
    expect(r.clips[0]).toMatchObject({
      assetId: ids.a,
      startSec: 4,
      line: 0,
      caption: 'Máy câu bền và nhẹ',
    });
    expect(r.clips[0].endSec).toBeCloseTo(5.25, 1);
    // 16 letters take 0.8 s, then 0.8 s at the end: 1.75 s shared 3 to 4 between the scenes.
    expect(r.clips[1]).toMatchObject({ assetId: ids.a, startSec: 15.34, line: 1 });
    expect(r.clips[1].endSec).toBeCloseTo(16.09, 1);
    expect(r.clips[2]).toMatchObject({ assetId: ids.b, startSec: 0, line: 1 });
    expect(r.clips[2].endSec).toBeCloseTo(1, 1);
    expect(r.times[0].start).toBe(0.15);
    expect(r.times[1].start).toBeCloseTo(1.4, 1);
    expect(r.totalSec).toBeGreaterThan(2.8);
    expect(r.totalSec).toBeLessThan(3.3);

    const [item] = await db`SELECT tags, status FROM content.items WHERE id = ${r.itemId}`;
    expect(item!.tags).toEqual(expect.arrayContaining(['nova', 'storyboard-voice']));
    expect(item!.status).toBe('draft');
    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.storyboard_voice.created' AND target_id = ${r.itemId}`;
    expect(audit[0]!.metadata).toMatchObject({ parts: 3, sourceAssetIds: [ids.a, ids.b] });

    // The parts make an assembly a worker that prints the lines can take.
    const made = await http
      .post(`${C}/assemble`)
      .set(as())
      .send({
        clips: r.clips.map(
          (c: { assetId: string; startSec: number; endSec: number; caption: string }) => ({
            assetId: c.assetId,
            startSec: c.startSec,
            endSec: c.endSec,
            caption: c.caption,
          }),
        ),
        voiceItemId: r.itemId,
      })
      .expect(202);
    expect(made.body.status).toBe('queued');
  });
});
