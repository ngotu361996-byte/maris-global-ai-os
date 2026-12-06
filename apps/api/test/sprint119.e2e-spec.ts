import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  assembleVideoSchema,
  ASSEMBLE_LIMITS,
  AUTO_VIDEO,
  autoVideoAssembly,
  autoVideoLines,
  WORKER_FEATURES,
  type StoryboardScene,
  type TextAreasResult,
} from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 119 (Media AI): "Làm video tự động", one button for a whole video, chosen by the owner.
 * The page runs the steps of the assembly form in order; what it sends to be assembled is made by
 * `autoVideoAssembly`: the scenes AI picked cut to the voice, every line printed in one place,
 * the old text erased, the voice from the start and the source turned low.
 */
const OWNER = {
  email: 'owner119@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Một nút',
};
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const VOICE = '00000000-0000-4000-8000-0000000000cc';
const scene = (
  ref: number,
  assetId: string,
  start: number,
  end: number,
  level: StoryboardScene['level'],
) =>
  ({ ref, assetId, scene: ref, start, end, note: `cảnh ${ref}`, level }) satisfies StoryboardScene;
const COVER = { x: 10, y: 80, w: 80, h: 6, mode: 'blur' as const, color: '#000000' };

describe('Sprint 119: the assembly one button makes', () => {
  const scenes = [
    scene(0, A, 0, 3, 'hard'),
    scene(1, A, 3, 5, 'clean'),
    scene(2, B, 0, 6, 'clean'),
    scene(3, B, 6, 8, 'easy'),
  ];

  it('gives a line with no scene the cleanest and longest scene not shown yet', () => {
    const lines = autoVideoLines({
      scenes,
      lines: [
        { text: 'Một', scenes: [1] },
        { text: 'Hai', scenes: [] },
        { text: 'Ba', scenes: [9] },
      ],
    });
    // Scene 2 is clean and the longest; scene 9 does not exist.
    expect(lines.map((l) => l.scenes)).toEqual([[1], [2], [3]]);
    // Every scene shown already: the best one is shown again rather than nothing.
    const again = autoVideoLines({
      scenes: [scene(0, A, 0, 3, 'clean')],
      lines: [
        { text: 'Một', scenes: [0] },
        { text: 'Hai', scenes: [] },
      ],
    });
    expect(again.map((l) => l.scenes)).toEqual([[0], [0]]);
  });

  it('keeps to the parts allowed, the line with most scenes giving its shortest', () => {
    const many = Array.from({ length: ASSEMBLE_LIMITS.clipsMax + 2 }, (_, i) =>
      scene(i, A, i * 2, i * 2 + 1 + (i % 3), 'clean'),
    );
    const refs = many.map((s) => s.ref);
    const lines = autoVideoLines({
      scenes: many,
      lines: [
        { text: 'Một', scenes: refs.slice(0, 3) },
        { text: 'Hai', scenes: refs.slice(3) },
      ],
    });
    expect(lines.reduce((n, l) => n + l.scenes.length, 0)).toBe(ASSEMBLE_LIMITS.clipsMax);
    expect(lines[0]!.scenes).toEqual(refs.slice(0, 3));
  });

  it('cuts the scenes to the voice, prints each line, erases the old text', () => {
    const body = autoVideoAssembly({
      board: {
        scenes,
        lines: [
          { text: 'Máy câu êm', scenes: [1] },
          { text: 'Mua ngay', scenes: [2] },
        ],
        durations: { [A]: 5, [B]: 8 },
      },
      read: { seconds: [1, 1.5], itemId: VOICE },
      covers: { [A]: [COVER] },
      musicAssetId: null,
      logo: { assetId: B, position: 'top-left' },
      title: '  Máy câu · Video tự động ',
    });
    const parsed = assembleVideoSchema.parse(body);
    expect(parsed.clips).toEqual([
      expect.objectContaining({
        assetId: A,
        startSec: 3,
        caption: 'Máy câu êm',
        covers: [expect.objectContaining({ mode: 'erase', y: 80 })],
      }),
      expect.objectContaining({ assetId: B, startSec: 0, caption: 'Mua ngay' }),
    ]);
    // 0.15 s before the line, 1 s read, 0.2 s after.
    expect(parsed.clips[0]!.endSec).toBeCloseTo(4.35, 2);
    expect(parsed.clips[1]!.covers).toEqual([]);
    expect(parsed).toMatchObject({
      voiceItemId: VOICE,
      voiceStartSec: 0,
      clipVolume: AUTO_VIDEO.clipVolume,
      captionAt: 'fixed',
      transition: 'none',
      logoAssetId: B,
      logo: { position: 'top-left', sizePct: AUTO_VIDEO.logoSizePct },
      title: 'Máy câu · Video tự động',
    });
    expect(() =>
      autoVideoAssembly({
        board: { scenes: [], lines: [{ text: 'Một', scenes: [] }], durations: {} },
        read: { seconds: [1], itemId: VOICE },
        covers: {},
      }),
    ).toThrow('chưa có cảnh nào');
  });
});

const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
const CAPS = ['diagnostics', 'media.video', 'media.analyze', 'media.find_text', 'media.assemble'];
const beat = {
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities: [...CAPS, ...WORKER_FEATURES],
};
const SPLIT = {
  durationSec: 12,
  scenes: [
    { start: 0, end: 4 },
    { start: 4, end: 9 },
    { start: 9, end: 12 },
  ],
  sheet: { cols: 3, rows: 1, cellW: 320, cellH: 180 },
};
/** An old subtitle low in the frame from 4 s to 9 s, on a plain surround. */
const TEXT: TextAreasResult = {
  frames: 24,
  areas: [
    {
      x: 10,
      y: 80,
      w: 80,
      h: 5,
      share: 0.4,
      busy: 10,
      pieces: [{ x: 20, y: 80, w: 60, h: 5, first: 8, last: 18, fromSec: 4, toSec: 9, busy: 10 }],
    },
  ],
};

describe('Sprint 119 (e2e): every step the button runs, in order', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let key = '';
  let video = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = () => ({ 'X-Maris-Device': key });
  const C = '/api/v1/content';
  const claim = async () =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent())
        .send({ capabilities: beat.capabilities })
        .expect(200)
    ).body.job;
  const finish = (id: string, result: object) =>
    http
      .post(`/api/v1/agent/jobs/${id}/finish`)
      .set(agent())
      .send({ status: 'completed', result })
      .expect(200);

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Máy câu Golf DC`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'm.mp4')
        .send(mp4('m'))
        .expect(201)
    ).body.id;
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'VIDEO-19', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'VIDEO-19' } })
        .expect(200)
    ).body.token;
    await http.post('/api/v1/agent/heartbeat').set(agent()).send(beat).expect(200);
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-119' })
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

  it('looks, writes, reads, picks, and sends an assembly with the old text erased', async () => {
    // 1. Look: split and described, searched for old text.
    const split = (await http.post(`${C}/assets/${video}/analyze`).set(as()).send({}).expect(202))
      .body;
    expect((await claim()).id).toBe(split.id);
    await http
      .post(`/api/v1/agent/jobs/${split.id}/outputs?preset=scenes`)
      .set(agent())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'scenes.png')
      .send(Buffer.concat([PNG, Buffer.from(split.id)]))
      .expect(201);
    await finish(split.id, SPLIT);
    fake.reply = () =>
      JSON.stringify({
        scenes: ['Máy câu trên tay', 'Quay tay máy câu', 'Cận cảnh phanh'],
        summary: 'Video giới thiệu máy câu.',
      });
    await http.post(`${C}/assets/${video}/analyze/describe`).set(as()).send({}).expect(201);
    const search = (
      await http.post(`${C}/assets/${video}/find-text`).set(as()).send({}).expect(202)
    ).body;
    expect((await claim()).id).toBe(search.id);
    await finish(search.id, TEXT);
    const covers = (await http.get(`${C}/assets/${video}/find-text`).set(as()).expect(200)).body
      .search.covers;
    expect(covers).toHaveLength(1);

    // 2. Write, 3. read.
    fake.reply = () => JSON.stringify({ lines: ['Máy câu quay rất êm.', 'Nhắn tin ngay nhé!'] });
    const script = (
      await http
        .post(`${C}/assemble/storyboard/script`)
        .set(as())
        .send({ assetIds: [video], goal: '', targetSec: 15, language: 'vi' })
        .expect(200)
    ).body;
    const read = (
      await http
        .post(`${C}/assemble/storyboard/read`)
        .set(as())
        .send({ lines: script.lines, language: 'vi', voice: 'nova', style: null })
        .expect(201)
    ).body;

    // 4. Pick: the AI leaves the second line without a scene.
    fake.reply = () =>
      JSON.stringify({
        lines: [
          { line: 1, scenes: [2] },
          { line: 2, scenes: [] },
        ],
      });
    const board = (
      await http
        .post(`${C}/assemble/storyboard/scenes`)
        .set(as())
        .send({
          assetIds: [video],
          lines: script.lines.map((text: string, i: number) => ({
            text,
            seconds: read.slots[i].end - read.slots[i].start,
          })),
          language: 'vi',
        })
        .expect(200)
    ).body;
    fake.reply = undefined;

    // 5. Assemble.
    const body = autoVideoAssembly({
      board,
      read,
      covers: { [video]: covers },
      title: 'Máy câu Golf DC · Video tự động',
    });
    expect(body.clips.map((c) => c.caption)).toEqual(script.lines);
    const queued = (await http.post(`${C}/assemble`).set(as()).send(body).expect(202)).body;
    const job = await claim();
    expect(job.id).toBe(queued.id);
    expect(job.input).toMatchObject({
      voiceItemId: read.itemId,
      captionAt: 'fixed',
      clipVolume: AUTO_VIDEO.clipVolume,
      title: 'Máy câu Golf DC · Video tự động',
    });
    // The second line was given the clean scene not shown yet: the first, before the subtitle.
    expect(job.input.clips.map((c: { startSec: number }) => c.startSec)).toEqual([4, 0]);
    for (const c of job.input.clips) expect(c.covers[0].mode).toBe('erase');
  });
});
