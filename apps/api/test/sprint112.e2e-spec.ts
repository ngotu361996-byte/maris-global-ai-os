import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  parseStoryboardScenes,
  parseStoryboardScript,
  storyboardCuts,
  storyboardScenesPrompt,
  storyboardScriptPrompt,
  storyboardShort,
  storyboardSlots,
  WORKER_FEATURES,
} from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 112 (Media AI): AI dựng video in the owner's order. The script is written first and read
 * aloud; the videos are then split and searched for old text; the scenes of each line are picked
 * last and cut to the time the line was read.
 */
const OWNER = {
  email: 'owner112@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Kịch bản trước',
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
  durationSec: 12,
  scenes: [
    { start: 0, end: 4 },
    { start: 4, end: 9 },
    { start: 9, end: 12 },
  ],
  sheet: { cols: 3, rows: 1, cellW: 320, cellH: 180 },
};
const NOTES = {
  scenes: ['Ba chiếc phao trên tay', 'Phao cắm trong nước', 'Cận cảnh đầu phao đỏ vàng'],
  summary: 'Video giới thiệu bộ ba phao câu.',
};

describe('Sprint 112: script first, then the voice, then the scenes', () => {
  const A = '00000000-0000-4000-8000-00000000000a';

  it('gives each line read a stretch of the video, one after another', () => {
    expect(storyboardSlots([1, 2])).toEqual({
      slots: [
        { start: 0, end: 1.35 },
        { start: 1.35, end: 4.3 },
      ],
      times: [
        { start: 0.15, end: 1.15 },
        { start: 1.5, end: 3.5 },
      ],
      totalSec: 4.3,
    });
  });

  it('cuts the scenes to fill those stretches, and says where picture is lacking', () => {
    const { slots } = storyboardSlots([1, 2]);
    const filled = storyboardCuts(
      [
        { text: 'a', scenes: [{ assetId: A, startSec: 0, endSec: 4 }] },
        { text: 'b', scenes: [{ assetId: A, startSec: 4, endSec: 9 }] },
      ],
      [1, 2],
      { [A]: 12 },
    );
    expect(storyboardShort(filled.clips, slots)).toEqual([0, 0]);
    expect(filled.totalSec).toBe(4.3);
    // A one-second scene at the end of its video cannot fill three seconds.
    const short = storyboardCuts(
      [
        { text: 'a', scenes: [{ assetId: A, startSec: 0, endSec: 4 }] },
        { text: 'b', scenes: [{ assetId: A, startSec: 11, endSec: 12 }] },
      ],
      [1, 2],
      { [A]: 12 },
    );
    const lack = storyboardShort(short.clips, slots);
    expect(lack[0]).toBe(0);
    // 2.95 s wanted, 1 s there.
    expect(lack[1]).toBeGreaterThan(1.8);
    expect(lack[1]).toBeLessThan(2.01);
  });

  it('asks for a script from the videos and the goal alone', () => {
    const p = storyboardScriptPrompt(
      [
        { title: '三支高灵敏浮漂', summary: 'Ba chiếc phao' },
        { title: 'Phao B', summary: null },
      ],
      'bán phao',
      30,
      'vi',
    );
    expect(p).toContain('Video 1 “三支高灵敏浮漂”: Ba chiếc phao');
    expect(p).toContain('Video 2 “Phao B”');
    expect(p).toContain('khoảng 6 câu');
    expect(p).toContain('Mục tiêu của video: bán phao');
    expect(parseStoryboardScript('{"lines": [" Một  câu ", "", {"text": "Hai"}, 3]}')).toEqual([
      'Một câu',
      'Hai',
    ]);
    expect(() => parseStoryboardScript('{"lines": []}')).toThrow('không viết được câu nào');
    expect(() => parseStoryboardScript('xin chào')).toThrow('JSON');
  });

  it('asks for the scenes of each line with the seconds it owns', () => {
    const p = storyboardScenesPrompt(
      [{ title: 'Phao' }],
      [
        {
          ref: 0,
          video: 0,
          assetId: A,
          scene: 0,
          start: 0,
          end: 4,
          note: 'Phao trên tay',
          level: 'clean',
        },
      ],
      [{ text: 'Nhìn xem', seconds: 2.345 }],
    );
    expect(p).toContain('Câu 1 (2.3 giây): Nhìn xem');
    expect(p).toContain('Cảnh 1 (video 1, 4 giây, Sạch): Phao trên tay');
    expect(
      parseStoryboardScenes(
        '{"lines": [{"line": 2, "scenes": [1, 9, 1]}, {"line": 1, "scenes": [2, 3]}]}',
        3,
        3,
      ),
    ).toEqual([[1, 2], [0], []]);
    expect(() => parseStoryboardScenes('{"lines": [{"line": 1, "scenes": [7]}]}', 1, 3)).toThrow(
      'không chọn được cảnh',
    );
  });
});

describe('Sprint 112 (e2e): AI dựng video in the owner order', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let key = '';
  const ids = { a: '', fresh: '' };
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
    (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=${encodeURIComponent(title)}`,
        `${tag}.mp4`,
        mp4(tag),
      )
    ).body.id as string;
  const script = (body: object) =>
    http.post(`${C}/assemble/storyboard/script`).set(as()).send(body);
  const read = (body: object) => http.post(`${C}/assemble/storyboard/read`).set(as()).send(body);
  const scenes = (body: object) =>
    http.post(`${C}/assemble/storyboard/scenes`).set(as()).send(body);

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await video('Bộ ba phao câu nhạy', 'a');
    ids.fresh = await video('Phao chưa chia cảnh', 'c');
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'VIDEO-02', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'VIDEO-02' } })
        .expect(200)
    ).body.token;
    await http
      .post('/api/v1/agent/heartbeat')
      .set(agent())
      .send({ ...beat, capabilities: [...CAPS, ...WORKER_FEATURES] })
      .expect(200);
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-112' })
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
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('writes the script before any video is split', async () => {
    await http
      .post(`${C}/assemble/storyboard/script`)
      .send({ assetIds: [ids.a] })
      .expect(401);
    await script({ assetIds: [] }).expect(400);
    await script({ assetIds: [ids.a], other: 1 }).expect(400);
    await script({ assetIds: ['00000000-0000-4000-8000-000000000001'] }).expect(404);
    const before = chats().length;
    fake.reply = () =>
      JSON.stringify({ lines: ['Bạn có thích câu cá không?', 'Nhìn xem, ba chiếc phao.'] });
    const r = (
      await script({ assetIds: [ids.a, ids.fresh], goal: 'bán phao', targetSec: 15 }).expect(200)
    ).body;
    expect(r.lines).toEqual(['Bạn có thích câu cá không?', 'Nhìn xem, ba chiếc phao.']);
    expect(r.skipped).toEqual([]);
    expect(chats().length - before).toBe(1);
    const asked = chats().at(-1)!.body.messages.at(-1).content as string;
    expect(asked).toContain('Video 1 “Bộ ba phao câu nhạy”');
    expect(asked).toContain('Video 2 “Phao chưa chia cảnh”');
    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.storyboard.scripted' AND tenant_id = ${tenantId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ lines: 2, targetSec: 15, goal: 'bán phao' });
    fake.reply = () => 'Không biết';
    expect((await script({ assetIds: [ids.a] }).expect(502)).body.error.code).toBe(
      'STORYBOARD_AI_UNREADABLE',
    );
    fake.reply = undefined;
  });

  it('reads the script, each line owning the time it takes', async () => {
    await read({ lines: [] }).expect(400);
    await read({ lines: [' '] }).expect(400);
    await read({ lines: ['Hello'], language: 'en', voice: 'azure-hoaimy' }).expect(400);
    const before = speeches().length;
    const r = (
      await read({ lines: ['Máy câu bền và nhẹ', 'Mua ngay hôm nay'], voice: 'nova' }).expect(201)
    ).body;
    expect(speeches().length - before).toBe(2);
    expect(r).toMatchObject({ voice: 'nova', lines: 2 });
    // 18 letters take 0.9 s and 16 take 0.8 s with the fake voice.
    expect(r.seconds[0]).toBeCloseTo(0.9, 1);
    expect(r.seconds[1]).toBeCloseTo(0.8, 1);
    expect(r.slots[0].start).toBe(0);
    expect(r.slots[1].start).toBeCloseTo(r.slots[0].end, 2);
    expect(r.times[0].start).toBe(0.15);
    expect(r.totalSec).toBeCloseTo(r.slots[1].end, 2);
    const said = speeches().at(-1)!.body.instructions as string;
    expect(said).toContain('Câu ngay trước là: “Máy câu bền và nhẹ”');
    const [item] = await db`SELECT tags FROM content.items WHERE id = ${r.itemId}`;
    expect(item!.tags).toEqual(expect.arrayContaining(['nova', 'storyboard-voice']));
  });

  it('picks the scenes of each line once the videos are split and described', async () => {
    const lines = [
      { text: 'Bạn có thích câu cá không?', seconds: 1.6 },
      { text: 'Nhìn xem, ba chiếc phao.', seconds: 2.1 },
    ];
    expect((await scenes({ assetIds: [ids.fresh], lines }).expect(400)).body.error.code).toBe(
      'SCENES_NOT_DESCRIBED',
    );
    await scenes({ assetIds: [ids.a], lines: [{ text: 'x', seconds: 0 }] }).expect(400);
    // Split and describe the first video.
    const queued = (await http.post(`${C}/assets/${ids.a}/analyze`).set(as()).send({}).expect(202))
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
    fake.reply = () => JSON.stringify(NOTES);
    await http.post(`${C}/assets/${ids.a}/analyze/describe`).set(as()).send({}).expect(201);
    // The script now hears what the described video is about.
    fake.reply = () => JSON.stringify({ lines: ['Một'] });
    await script({ assetIds: [ids.a] }).expect(200);
    expect(chats().at(-1)!.body.messages.at(-1).content).toContain(
      'Video 1 “Bộ ba phao câu nhạy”: Video giới thiệu bộ ba phao câu.',
    );

    fake.reply = () =>
      JSON.stringify({
        lines: [
          { line: 1, scenes: [1] },
          { line: 2, scenes: [3, 2] },
        ],
      });
    const r = (await scenes({ assetIds: [ids.a, ids.fresh], lines }).expect(200)).body;
    expect(r.lines).toEqual([
      { text: 'Bạn có thích câu cá không?', scenes: [0] },
      { text: 'Nhìn xem, ba chiếc phao.', scenes: [2, 1] },
    ]);
    expect(r.scenes).toHaveLength(3);
    expect(r.durations).toEqual({ [ids.a]: 12 });
    expect(r.skipped.map((v: { assetId: string }) => v.assetId)).toEqual([ids.fresh]);
    const asked = chats().at(-1)!.body.messages.at(-1).content as string;
    expect(asked).toContain('Câu 2 (2.1 giây): Nhìn xem, ba chiếc phao.');
    expect(asked).toContain('Cảnh 3 (video 1, 3 giây): Cận cảnh đầu phao đỏ vàng');
    const audit = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.storyboard.scenes_picked' AND tenant_id = ${tenantId}`;
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ lines: 2, picked: 3, scenes: 3 });
    fake.reply = undefined;
  });
});
