import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { parseSceneNotes, SCENE_NOTE_LIMITS, sceneNotePrompt } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 59 (Media AI, skill vid.analyze, second part): an AI that looks at pictures is shown the
 * sheet of scene pictures a worker made and describes each scene; MARIS keeps the descriptions
 * with the analysis.
 */
const OWNER = {
  email: 'owner59@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Mô tả cảnh',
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
    { start: 4, end: 9.04 },
    { start: 9.04, end: 12 },
  ],
  sheet: { cols: 3, rows: 1, cellW: 320, cellH: 180 },
};
const NOTES = {
  scenes: ['Một người cầm cần câu bên hồ', 'Cận cảnh máy câu màu đen', 'Con cá được kéo lên bờ'],
  summary: 'Video giới thiệu cần câu bên hồ.',
};

describe('Sprint 59: reading the answer of the AI', () => {
  it('tells the AI how the sheet is laid out and how many scenes to describe', () => {
    const p = sceneNotePrompt(RESULT.scenes, RESULT.sheet);
    expect(p).toContain('3 ô ảnh');
    expect(p).toContain('3 ô một hàng');
    expect(p).toContain('Cảnh 2: 0:04–0:09');
    expect(p).toContain('đúng 3 phần tử');
  });

  it('takes the JSON object out of an answer and tidies the texts', () => {
    expect(
      parseSceneNotes(
        'Đây là kết quả:\n```json\n{"scenes": ["  Một \\n người ", "b"], "summary": " Tóm  tắt "}\n```',
        2,
      ),
    ).toEqual({ scenes: ['Một người', 'b'], summary: 'Tóm tắt' });
    const long = parseSceneNotes(JSON.stringify({ scenes: ['a'.repeat(900)] }), 1);
    expect(long.scenes[0]).toHaveLength(SCENE_NOTE_LIMITS.sceneMax);
    expect(long.summary).toBe('');
  });

  it('refuses an answer that does not describe every scene', () => {
    expect(() => parseSceneNotes('Xin chào', 2)).toThrow('không trả lời bằng JSON');
    expect(() => parseSceneNotes('{"scenes": [}', 2)).toThrow('không đọc được');
    expect(() => parseSceneNotes('{"summary": "x"}', 2)).toThrow('danh sách');
    expect(() => parseSceneNotes('{"scenes": ["a", 2]}', 2)).toThrow('danh sách');
    expect(() => parseSceneNotes('{"scenes": ["a"]}', 2)).toThrow('1 cảnh trong khi video có 2');
    expect(() => parseSceneNotes('{"scenes": ["a", " "]}', 2)).toThrow('bỏ trống');
  });
});

describe('Sprint 59 (e2e): an AI describes the scenes of a video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let memberToken = '';
  let tenantId = '';
  let key = '';
  const ids = { video: '', job: '', sheet: '' };
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const agent = () => ({ 'X-Maris-Device': key });
  const C = '/api/v1/content';
  const A = (id = ids.video) => `${C}/assets/${id}/analyze`;
  const D = (id = ids.video) => `${A(id)}/describe`;
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const count = async (table: 'content.scene_notes' | 'ai.provider_calls') =>
    (await db.unsafe(`SELECT count(*)::int AS n FROM ${table}`))[0]!.n as number;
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
  /** Asks for an analysis and has the worker finish it with a sheet. */
  async function analysed(
    queued: { id: string } | null = null,
  ): Promise<{ job: string; sheet: string }> {
    queued ??= (await http.post(A()).set(as()).send({}).expect(202)).body as { id: string };
    const job = (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent())
        .send({ capabilities: CAPS })
        .expect(200)
    ).body.job;
    expect(job.id).toBe(queued.id);
    const saved = (
      await upload(
        `/api/v1/agent/jobs/${job.id}/outputs?preset=scenes`,
        'scenes.png',
        Buffer.concat([PNG, Buffer.from(job.id)]),
        agent(),
      ).expect(201)
    ).body;
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent())
      .send({ status: 'completed', result: RESULT })
      .expect(200);
    return { job: job.id as string, sheet: saved.itemId as string };
  }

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
      .send({ email: 's59.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    ids.video = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video ba cảnh`, 'ba.mp4', mp4('a'))
    ).body.id;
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
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs the scenes first, an AI provider, and the right to use AI', async () => {
    await http.post(D()).send({}).expect(401);
    await http.post(D()).set(as(memberToken)).send({}).expect(403);
    await http.post(D('00000000-0000-4000-8000-000000000000')).set(as()).send({}).expect(404);
    expect((await http.post(D()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SCENES_NOT_READY',
    );
    // An analysis that is still waiting for a worker is not ready either.
    const queued = (await http.post(A()).set(as()).send({}).expect(202)).body;
    expect((await http.post(D()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SCENES_NOT_READY',
    );

    ({ job: ids.job, sheet: ids.sheet } = await analysed(queued));
    expect((await http.get(A()).set(as()).expect(200)).body.analysis.notes).toBeNull();
    expect((await http.post(D()).set(as()).send({}).expect(409)).body.error.code).toBe(
      'NO_PROVIDER',
    );
    expect(chats()).toHaveLength(0);
    expect(await count('content.scene_notes')).toBe(0);
  });

  it('shows the AI the sheet and keeps one description per scene', async () => {
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-59' })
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
    fake.reply = () => `Kết quả:\n${JSON.stringify(NOTES)}`;
    const r = (await http.post(D()).set(as()).send({}).expect(201)).body;
    expect(r).toMatchObject({
      id: ids.job,
      status: 'completed',
      scenes: RESULT.scenes,
      notes: { scenes: NOTES.scenes, summary: NOTES.summary, model: 'fake-large' },
    });
    expect(typeof r.notes.at).toBe('string');

    // One request, with the rules, the layout of the sheet and the sheet itself as a picture.
    expect(chats()).toHaveLength(1);
    const sent = chats()[0]!;
    expect(sent.headers.authorization).toBe('Bearer sk-fake-59');
    const [system, user] = sent.body.messages;
    expect(system.role).toBe('system');
    expect(system.content).toContain('Chỉ tả những gì nhìn thấy');
    expect(user.content[0].text).toContain('3 ô ảnh');
    expect(user.content[1].image_url.url).toBe(
      `data:image/png;base64,${Buffer.concat([PNG, Buffer.from(ids.job)]).toString('base64')}`,
    );

    expect((await http.get(A()).set(as()).expect(200)).body.analysis.notes).toEqual(r.notes);
    const [call] = await db`
      SELECT outcome, model, content_item_id, input_tokens FROM ai.provider_calls`;
    expect(call).toMatchObject({
      outcome: 'ok',
      model: 'fake-large',
      content_item_id: ids.sheet,
      input_tokens: 1000,
    });
    const [audit] = await db`
      SELECT metadata, target_id FROM security.audit_logs
      WHERE action = 'content.media.analysis.described' AND tenant_id = ${tenantId}`;
    expect(audit!.target_id).toBe(ids.video);
    expect(audit!.metadata).toMatchObject({ jobId: ids.job, scenes: 3, model: 'fake-large' });
  });

  it('replaces the descriptions when asked again', async () => {
    fake.reply = () => JSON.stringify({ scenes: ['a', 'b', 'c'], summary: '' });
    const r = (await http.post(D()).set(as()).send({}).expect(201)).body;
    expect(r.notes).toMatchObject({ scenes: ['a', 'b', 'c'], summary: '' });
    expect(await count('content.scene_notes')).toBe(1);
    expect(await count('ai.provider_calls')).toBe(2);
  });

  it('keeps what it had when the AI answers with something it cannot use', async () => {
    fake.reply = () => JSON.stringify({ scenes: ['chỉ một cảnh'] });
    const wrong = (await http.post(D()).set(as()).send({}).expect(502)).body.error;
    expect(wrong.code).toBe('SCENES_AI_UNREADABLE');
    expect(wrong.message).toContain('1 cảnh trong khi video có 3');
    fake.reply = () => 'Tôi không xem được ảnh.';
    expect((await http.post(D()).set(as()).send({}).expect(502)).body.error.code).toBe(
      'SCENES_AI_UNREADABLE',
    );
    // The calls were made and are recorded; the descriptions are the earlier ones.
    expect(await count('ai.provider_calls')).toBe(4);
    expect((await http.get(A()).set(as()).expect(200)).body.analysis.notes.scenes).toEqual([
      'a',
      'b',
      'c',
    ]);
    const [n] = await db`
      SELECT count(*)::int AS n FROM security.audit_logs
      WHERE action = 'content.media.analysis.described'`;
    expect(n!.n).toBe(2);
  });

  it('says so when the AI provider fails', async () => {
    fake.modes.a = '401';
    try {
      const r = (await http.post(D()).set(as()).send({}).expect(502)).body.error;
      expect(r.code).toBe('SCENES_AI_FAILED');
    } finally {
      fake.modes.a = 'ok';
    }
    expect((await http.get(A()).set(as()).expect(200)).body.analysis.notes.scenes).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('stops for the emergency stop and for a video that may not be used', async () => {
    const before = chats().length;
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    await http.post(D()).set(as()).send({}).expect(423);
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    await http
      .patch(`${C}/assets/${ids.video}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    expect((await http.post(D()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    await http
      .patch(`${C}/assets/${ids.video}`)
      .set(as())
      .send({ rightsStatus: 'owned' })
      .expect(200);
    expect(chats()).toHaveLength(before);
  });

  it('starts without descriptions when the video is analysed again', async () => {
    fake.reply = () => JSON.stringify(NOTES);
    const again = await analysed();
    expect(again.job).not.toBe(ids.job);
    expect((await http.get(A()).set(as()).expect(200)).body.analysis).toMatchObject({
      id: again.job,
      notes: null,
    });
    const r = (await http.post(D()).set(as()).send({}).expect(201)).body;
    expect(r).toMatchObject({ id: again.job, notes: { scenes: NOTES.scenes } });
    expect(await count('content.scene_notes')).toBe(2);
  });
});
