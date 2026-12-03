import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  CREATIVE_BRIEF,
  CREATIVE_BRIEF_RULES,
  CREATIVE_TOOL_KEYS,
  CREATIVE_TOOLS,
  creativeBriefPrompt,
  creativeStepCostUsd,
  parseCreativePlan,
  type CreativeAsset,
} from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 82 (Media AI, Sprint E): the AI Creative Director. A person says what they need; an AI is
 * told the titles of the images and videos of the library and the tools MARIS has, and proposes a
 * plan. MARIS checks the plan and works out its cost and time. Nothing is queued or made.
 */
const OWNER = {
  email: 'owner82@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Đạo Diễn',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);
const mp4 = (tag: string) =>
  Buffer.concat([
    Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
    Buffer.from('00000008667265650000000c6d646174deadbeef', 'hex'),
    Buffer.from(tag),
  ]);

const ASSETS: CreativeAsset[] = [
  { id: 'a', title: 'Phao câu đỏ', kind: 'image', description: 'Ảnh sản phẩm nền trắng' },
  { id: 'b', title: 'Quay ở hồ', kind: 'video', description: '' },
];

describe('Sprint 82: what the Creative Director is asked and how its answer is read', () => {
  it('tells the AI the request, the files and every tool', () => {
    const p = creativeBriefPrompt('3 video dọc cho phao câu', ASSETS);
    expect(p).toContain('Yêu cầu của người dùng: 3 video dọc cho phao câu');
    expect(p).toContain('Tệp 1 (ảnh): Phao câu đỏ. Ảnh sản phẩm nền trắng');
    expect(p).toContain('Tệp 2 (video): Quay ở hồ');
    for (const k of CREATIVE_TOOL_KEYS) expect(p).toContain(`${k} (cho `);
    expect(p).toContain('vid.image_to_video (cho ảnh, tốn tiền theo giây)');
    expect(p).toContain('img.remove_bg (cho ảnh, không tốn tiền)');
    // Covering old text on a video is a tool of its own (a real request asked for it).
    expect(p).toContain('vid.cover_text (cho video, không tốn tiền): tìm chữ cũ in sẵn trên video');
    // The AI is told to pick by its best guess instead of giving up on unclear file names.
    expect(CREATIVE_BRIEF_RULES).toContain('chọn những tệp đúng loại và có vẻ hợp nhất');
    expect(CREATIVE_BRIEF_RULES).toContain(
      'Chỉ trả về danh sách bước rỗng khi kho không có tệp nào đúng loại',
    );
  });

  it('keeps the steps it can check and counts the ones it leaves out', () => {
    const plan = parseCreativePlan(
      `Đây là kế hoạch: ${JSON.stringify({
        summary: '  Làm   ba video. ',
        steps: [
          { tool: 'img.remove_bg', file: 1, note: 'Tách nền phao', count: 1 },
          { tool: 'vid.image_to_video', file: 1, note: 'Phao nổi', count: 9, seconds: 99 },
          { tool: 'vid.image_to_video', file: 1, note: 'Không nói số giây' },
          // A video tool on an image, an image tool on a video, a file and a tool that are not there.
          { tool: 'vid.subtitle', file: 1, note: 'x' },
          { tool: 'img.marketplace', file: 2, note: 'x' },
          { tool: 'img.marketplace', file: 3, note: 'x' },
          { tool: 'img.paint_logo', file: 1, note: 'x' },
          { tool: 'toString', file: 1, note: 'x' },
          { tool: 'vid.reframe', file: 2, note: 'Dọc 9:16', count: 0 },
        ],
      })}`,
      ASSETS,
    );
    expect(plan.summary).toBe('Làm ba video.');
    expect(plan.dropped).toBe(5);
    expect(plan.steps).toEqual([
      { tool: 'img.remove_bg', file: 0, note: 'Tách nền phao', count: 1, seconds: null },
      { tool: 'vid.image_to_video', file: 0, note: 'Phao nổi', count: 5, seconds: 15 },
      { tool: 'vid.image_to_video', file: 0, note: 'Không nói số giây', count: 1, seconds: 5 },
      { tool: 'vid.reframe', file: 1, note: 'Dọc 9:16', count: 1, seconds: null },
    ]);
    // Free on the Worker; Kling by the second (0.094 × 15 × 5); paid by use is not known ahead.
    expect(plan.steps.map(creativeStepCostUsd)).toEqual([0, 7.05, 0.47, 0]);
    expect(
      creativeStepCostUsd({ tool: 'vid.localize', file: 1, note: '', count: 2, seconds: null }),
    ).toBeNull();
    expect(
      creativeStepCostUsd({ tool: 'img.relight', file: 0, note: '', count: 3, seconds: null }),
    ).toBe(0.15);
  });

  it('takes an empty plan that says what is missing, and refuses what it cannot use', () => {
    expect(
      parseCreativePlan('{"summary":"Kho chưa có video nào của sản phẩm.","steps":[]}', ASSETS),
    ).toEqual({ summary: 'Kho chưa có video nào của sản phẩm.', steps: [], dropped: 0 });
    const many = Array.from({ length: CREATIVE_BRIEF.stepsMax + 3 }, () => ({
      tool: 'img.marketplace',
      file: 1,
    }));
    const cut = parseCreativePlan(JSON.stringify({ summary: 's', steps: many }), ASSETS);
    expect(cut.steps).toHaveLength(CREATIVE_BRIEF.stepsMax);
    expect(cut.dropped).toBe(3);
    for (const bad of [
      'Tôi không làm được.',
      '{"summary": "x", "steps": ',
      '{"summary":"x"}',
      '{"summary":"","steps":[]}',
      '{"summary":"x","steps":[{"tool":"img.none","file":1}]}',
      '{"summary":"x","steps":[null]}',
    ])
      expect(() => parseCreativePlan(bad, ASSETS)).toThrow();
  });
});

describe('Sprint 82 (e2e): the AI Creative Director proposes a plan', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let memberToken = '';
  let tenantId = '';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const upload = (query: string, name: string, data: Buffer) =>
    http
      .post(`${C}/assets/upload?${query}`)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const ids = { photo: '', video: '', banned: '', archived: '', folder: '', provider: '' };
  const brief = (body: object, t = token) => http.post(`${C}/creative-brief`).set(as(t)).send(body);
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const count = async (table: 'content.items' | 'infra.worker_jobs') =>
    (
      await db.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenantId])
    )[0]!.n as number;
  const REQUEST = 'Làm 2 video dọc 5 giây cho phao câu đỏ để chạy quảng cáo TikTok';

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as {
      id: string;
      key: string;
    }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's82.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    ids.folder = (
      await http
        .post(`${C}/folders`)
        .set(as())
        .send({ name: 'Thư mục trống', library: 'source' })
        .expect(201)
    ).body.id;
    // Several uploads: more than the 5 seconds a hook gets when the whole suite is running.
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs a signed-in person who may generate, a real request, files and a provider', async () => {
    await http.post(`${C}/creative-brief`).send({ request: REQUEST }).expect(401);
    await brief({ request: REQUEST }, memberToken).expect(403);
    await brief({}).expect(400);
    await brief({ request: 'ngắn' }).expect(400);
    await brief({ request: 'x'.repeat(CREATIVE_BRIEF.requestMax + 1) }).expect(400);
    await brief({ request: REQUEST, steps: [] }).expect(400);
    expect((await brief({ request: REQUEST }).expect(409)).body.error.code).toBe(
      'CREATIVE_NO_ASSETS',
    );

    ids.photo = (
      await upload('rightsStatus=owned&title=Phao câu đỏ', 'phao.png', png('a')).expect(201)
    ).body.id;
    await http
      .patch(`${C}/assets/${ids.photo}`)
      .set(as())
      .send({ description: 'Ảnh sản phẩm\nnền trắng' })
      .expect(200);
    ids.video = (
      await upload('rightsStatus=owned&title=Quay ở hồ', 'ho.mp4', mp4('a')).expect(201)
    ).body.id;
    ids.banned = (
      await upload('rightsStatus=restricted&title=Ảnh cấm dùng', 'cam.png', png('b')).expect(201)
    ).body.id;
    ids.archived = (
      await upload('rightsStatus=owned&title=Ảnh đã cất', 'cat.png', png('c')).expect(201)
    ).body.id;
    await http.post(`${C}/assets/${ids.archived}/archive`).set(as()).send({}).expect(200);
    await http
      .post(`${C}/assets`)
      .set(as())
      .send({ title: 'Ghi chú chữ', kind: 'text', body: 'Phao câu bền', rightsStatus: 'owned' })
      .expect(201);

    expect((await brief({ request: REQUEST }).expect(409)).body.error.code).toBe('NO_PROVIDER');
    expect(
      (await brief({ request: REQUEST, folderId: ids.folder }).expect(409)).body.error.code,
    ).toBe('CREATIVE_NO_ASSETS');
    await brief({ request: REQUEST, folderId: '019b0000-0000-7000-8000-000000000000' }).expect(404);
    expect(chats()).toHaveLength(0);
  });

  it('tells the AI only about files that may be used, and returns a checked plan with its cost', async () => {
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-82' })
        .expect(201)
    ).body.reference;
    ids.provider = (
      await http
        .post('/api/v1/ai/providers')
        .set(as())
        .send({
          name: 'A',
          kind: 'openai',
          baseUrl: `${fake.baseUrl}/a`,
          secretRef,
          defaultModel: 'A-model',
        })
        .expect(201)
    ).body.id;
    // The newest file is file 1: the video, then the photo.
    fake.reply = () =>
      JSON.stringify({
        summary: 'Tách nền ảnh phao, làm 2 video từ ảnh, đổi khung video quay ở hồ.',
        steps: [
          { tool: 'img.remove_bg', file: 2, note: 'Tách nền phao đỏ', count: 1 },
          { tool: 'vid.image_to_video', file: 2, note: 'Phao nổi nhẹ', count: 2, seconds: 5 },
          { tool: 'vid.reframe', file: 1, note: 'Đổi sang dọc 9:16', count: 1 },
          { tool: 'vid.localize', file: 1, note: 'Bản tiếng Anh', count: 1 },
          { tool: 'vid.subtitle', file: 2, note: 'Sai loại tệp', count: 1 },
        ],
      });
    const before = {
      items: await count('content.items'),
      jobs: await count('infra.worker_jobs'),
    };
    const r = (await brief({ request: REQUEST }).expect(200)).body;

    const [system, user] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('đạo diễn sáng tạo');
    expect(user.content).toContain(`Yêu cầu của người dùng: ${REQUEST}`);
    expect(user.content).toContain('Kho có 2 tệp:');
    expect(user.content).toContain('Tệp 1 (video): Quay ở hồ');
    expect(user.content).toContain('Tệp 2 (ảnh): Phao câu đỏ. Ảnh sản phẩm nền trắng');
    for (const hidden of ['Ảnh cấm dùng', 'Ảnh đã cất', 'Ghi chú chữ', ids.photo])
      expect(user.content).not.toContain(hidden);

    expect(r).toMatchObject({
      summary: 'Tách nền ảnh phao, làm 2 video từ ảnh, đổi khung video quay ở hồ.',
      totalUsd: 0.94,
      unpriced: 1,
      totalMinutes:
        CREATIVE_TOOLS['img.remove_bg'].minutes +
        CREATIVE_TOOLS['vid.image_to_video'].minutes * 2 +
        CREATIVE_TOOLS['vid.reframe'].minutes +
        CREATIVE_TOOLS['vid.localize'].minutes,
      dropped: 1,
      assets: 2,
      model: 'A-model',
    });
    expect(r.steps).toHaveLength(4);
    expect(r.steps[0]).toEqual({
      tool: 'img.remove_bg',
      label: 'Tách nền ảnh',
      where: 'Sửa ảnh bằng AI',
      assetId: ids.photo,
      assetTitle: 'Phao câu đỏ',
      assetKind: 'image',
      note: 'Tách nền phao đỏ',
      count: 1,
      seconds: null,
      costUsd: 0,
      minutes: CREATIVE_TOOLS['img.remove_bg'].minutes,
      done: false,
    });
    expect(r.steps[1]).toMatchObject({ assetId: ids.photo, count: 2, seconds: 5, costUsd: 0.94 });
    expect(r.steps[2]).toMatchObject({ assetId: ids.video, tool: 'vid.reframe', costUsd: 0 });
    expect(r.steps[3]).toMatchObject({ tool: 'vid.localize', costUsd: null });

    // A proposal only: no content, no worker job.
    expect(await count('content.items')).toBe(before.items);
    expect(await count('infra.worker_jobs')).toBe(before.jobs);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.creative_brief.drafted' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      request: REQUEST,
      assets: 2,
      dropped: 1,
      estimateUsd: 0.94,
      model: 'A-model',
    });
    expect(audit!.metadata.steps[1]).toEqual({
      tool: 'vid.image_to_video',
      assetId: ids.photo,
      count: 2,
    });
    const [call] = await db`
      SELECT model, outcome FROM ai.provider_calls WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC, id DESC LIMIT 1`;
    expect(call).toMatchObject({ model: 'A-model', outcome: 'ok' });
  });

  it('returns a plan without steps when the AI says what is missing', async () => {
    fake.reply = () => '{"summary":"Kho chưa có ảnh của sản phẩm áo mưa.","steps":[]}';
    const r = (await brief({ request: 'Làm banner cho áo mưa trẻ em' }).expect(200)).body;
    expect(r).toMatchObject({
      summary: 'Kho chưa có ảnh của sản phẩm áo mưa.',
      steps: [],
      totalUsd: 0,
      unpriced: 0,
      totalMinutes: 0,
    });
  });

  it('says so when the AI answers badly or fails, and stops at the Emergency Stop', async () => {
    const audits = async () =>
      (
        await db`
          SELECT count(*)::int AS n FROM security.audit_logs
          WHERE action = 'content.creative_brief.drafted' AND tenant_id = ${tenantId}`
      )[0]!.n;
    const before = await audits();
    fake.reply = () => 'Tôi chưa hiểu yêu cầu.';
    const unreadable = (await brief({ request: REQUEST }).expect(502)).body.error;
    expect(unreadable.code).toBe('CREATIVE_AI_UNREADABLE');
    expect(unreadable.message).toContain('AI không trả lời bằng JSON');
    fake.reply = undefined;
    fake.modes.a = '500';
    expect((await brief({ request: REQUEST }).expect(502)).body.error.code).toBe(
      'CREATIVE_AI_FAILED',
    );
    fake.modes.a = 'ok';
    expect(await audits()).toBe(before);

    const sent = chats().length;
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect((await brief({ request: REQUEST }).expect(423)).body.error.code).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(chats()).toHaveLength(sent);
  });
});
