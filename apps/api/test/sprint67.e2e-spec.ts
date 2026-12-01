import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { assemblyDraftPrompt, parseAssemblyDraft } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 67 (Media AI, the Video Editor agent): from the described scenes of a video, an AI
 * proposes an assembly: which scenes, in what order, with which texts. The proposal fills the
 * assembly form; nothing is queued or saved until a person asks for the video.
 */
const OWNER = {
  email: 'owner67@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Đề xuất dựng',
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
const ANSWER = {
  scenes: [4, 2, 5],
  startText: 'Cá lên bờ chỉ sau vài giây',
  endText: 'Xem cần câu này ngay',
  title: 'Cần câu bên hồ',
  why: 'Mở bằng cảnh cá lên bờ để gây chú ý, kết bằng cảnh người câu cười.',
};

describe('Sprint 67: asking for a proposal and reading the answer', () => {
  it('lists every scene with its length and description, the goal and the length to keep to', () => {
    const p = assemblyDraftPrompt(RESULT.scenes, NOTES, 'bán cần câu cho người mới', 15);
    expect(p).toContain('Video có 5 cảnh');
    expect(p).toContain('Tóm tắt: Video giới thiệu cần câu bên hồ.');
    expect(p).toContain('Cảnh 2 (5 giây): Cận cảnh máy câu màu đen');
    expect(p).toContain('Cảnh 3 (0.3 giây)');
    expect(p).toContain('Mục tiêu của người dùng: bán cần câu cho người mới.');
    expect(p).toContain('không quá 15 giây');
    expect(assemblyDraftPrompt(RESULT.scenes, NOTES, '', 20)).toContain(
      'video ngắn giới thiệu sản phẩm',
    );
  });

  it('takes the scenes in the order the AI gives, with the texts tidied', () => {
    const d = parseAssemblyDraft(
      `Đề xuất:\n\`\`\`json\n${JSON.stringify({ ...ANSWER, startText: '  Cá  lên\n bờ ' })}\n\`\`\``,
      RESULT.scenes,
      20,
    );
    expect(d).toEqual({
      order: [3, 1, 4],
      startText: 'Cá lên bờ',
      endText: ANSWER.endText,
      title: ANSWER.title,
      why: ANSWER.why,
      dropped: 0,
      totalSec: 14,
    });
    const long = parseAssemblyDraft(
      JSON.stringify({ scenes: [1], startText: 'a'.repeat(500), endText: 7 }),
      RESULT.scenes,
      20,
    );
    expect(long.startText).toHaveLength(120);
    expect(long).toMatchObject({ endText: '', title: '', why: '' });
  });

  it('counts a scene once, leaves out a scene too short, and keeps to the length', () => {
    // Scene 3 lasts 0.3 seconds: too short to be a part.
    expect(parseAssemblyDraft('{"scenes": [4, 3, 4, 2]}', RESULT.scenes, 20)).toMatchObject({
      order: [3, 1],
      dropped: 0,
      totalSec: 11,
    });
    // 6 + 5 + 4 + 3 seconds is over 12: scenes are dropped from the end.
    expect(parseAssemblyDraft('{"scenes": [4, 2, 1, 5]}', RESULT.scenes, 12)).toMatchObject({
      order: [3, 1],
      dropped: 2,
      totalSec: 11,
    });
    // One scene always stays, even when it alone is longer than asked.
    expect(parseAssemblyDraft('{"scenes": [4, 2]}', RESULT.scenes, 5)).toMatchObject({
      order: [3],
      dropped: 1,
      totalSec: 6,
    });
  });

  it('refuses an answer it cannot use', () => {
    const parse = (a: string) => () => parseAssemblyDraft(a, RESULT.scenes, 20);
    expect(parse('Xin chào')).toThrow('không trả lời bằng JSON');
    expect(parse('{"scenes": [}')).toThrow('không đọc được');
    expect(parse('{"title": "x"}')).toThrow('danh sách số cảnh');
    expect(parse('{"scenes": [1, "2"]}')).toThrow('danh sách số cảnh');
    expect(parse('{"scenes": [1, 6]}')).toThrow('cảnh 6 trong khi video có 5');
    expect(parse('{"scenes": [0]}')).toThrow('cảnh 0');
    expect(parse('{"scenes": []}')).toThrow('không chọn được cảnh nào');
    expect(parse('{"scenes": [3]}')).toThrow('không chọn được cảnh nào');
  });
});

describe('Sprint 67 (e2e): an AI proposes an assembly from the scenes', () => {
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
  const P = (id = ids.video) => `${A(id)}/draft`;
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const count = async (table: 'ai.provider_calls' | 'infra.worker_jobs' | 'content.items') =>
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
      .send({ email: 's67.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    ids.video = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=Video năm cảnh`,
        'nam.mp4',
        mp4('a'),
      )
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

  it('needs the scenes, their descriptions, an AI provider, and the right to use AI', async () => {
    await http.post(P()).send({}).expect(401);
    await http.post(P()).set(as(memberToken)).send({}).expect(403);
    await http.post(P('00000000-0000-4000-8000-000000000000')).set(as()).send({}).expect(404);
    await http.post(P()).set(as()).send({ maxSec: 2 }).expect(400);
    await http.post(P()).set(as()).send({ other: 1 }).expect(400);
    expect((await http.post(P()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SCENES_NOT_READY',
    );
    ids.job = (await analysed()).job;
    expect((await http.post(P()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SCENES_NOT_DESCRIBED',
    );

    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-67' })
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
    await http.post(D()).set(as()).send({}).expect(201);

    await http
      .patch(`/api/v1/ai/providers/${provider.id}`)
      .set(as())
      .send({ enabled: false })
      .expect(200);
    expect((await http.post(P()).set(as()).send({}).expect(409)).body.error.code).toBe(
      'NO_PROVIDER',
    );
    await http
      .patch(`/api/v1/ai/providers/${provider.id}`)
      .set(as())
      .send({ enabled: true })
      .expect(200);
    expect(chats()).toHaveLength(1);
  });

  it('proposes the parts, the texts and a title, and queues nothing', async () => {
    const before = {
      jobs: await count('infra.worker_jobs'),
      items: await count('content.items'),
    };
    fake.reply = () => `Đề xuất của tôi:\n${JSON.stringify(ANSWER)}`;
    const r = (
      await http
        .post(P())
        .set(as())
        .send({ goal: 'bán cần câu cho người mới', maxSec: 20 })
        .expect(200)
    ).body;
    expect(r).toEqual({
      title: ANSWER.title,
      clips: [
        { assetId: ids.video, startSec: 9.34, endSec: 15.34, scene: 4 },
        { assetId: ids.video, startSec: 4, endSec: 9.04, scene: 2 },
        // The last scene runs to the end of the video.
        { assetId: ids.video, startSec: 15.34, endSec: null, scene: 5 },
      ],
      texts: [
        { text: ANSWER.startText, when: 'start', position: 'bottom', seconds: 3 },
        { text: ANSWER.endText, when: 'end', position: 'bottom', seconds: 3 },
      ],
      why: ANSWER.why,
      totalSec: 14,
      dropped: 0,
      model: 'fake-large',
    });

    // The AI got the rules and the descriptions as text: no picture is sent.
    expect(chats()).toHaveLength(2);
    const sent = chats()[1]!;
    expect(sent.headers.authorization).toBe('Bearer sk-fake-67');
    const [system, user] = sent.body.messages;
    expect(system.content).toContain('không bịa giá');
    expect(typeof user.content).toBe('string');
    expect(user.content).toContain('Cảnh 4 (6 giây): Con cá được kéo lên bờ');
    expect(user.content).toContain('bán cần câu cho người mới');
    expect(user.content).toContain('không quá 20 giây');

    expect(await count('infra.worker_jobs')).toBe(before.jobs);
    expect(await count('content.items')).toBe(before.items);
    expect(await count('ai.provider_calls')).toBe(2);
    const [audit] = await db`
      SELECT metadata, target_id FROM security.audit_logs
      WHERE action = 'content.media.assembly.drafted' AND tenant_id = ${tenantId}`;
    expect(audit!.target_id).toBe(ids.video);
    expect(audit!.metadata).toMatchObject({
      jobId: ids.job,
      goal: 'bán cần câu cho người mới',
      maxSec: 20,
      scenes: [4, 2, 5],
      dropped: 0,
      model: 'fake-large',
    });
  });

  it('gives a proposal the assembly form accepts as it is', async () => {
    const r = (await http.post(P()).set(as()).send({}).expect(200)).body;
    await http
      .post(`${C}/assemble`)
      .set(as())
      .send({
        title: r.title,
        clips: r.clips.map((c: { assetId: string; startSec: number; endSec: number | null }) => ({
          assetId: c.assetId,
          startSec: c.startSec,
          endSec: c.endSec,
        })),
        texts: r.texts,
      })
      .expect(202);
  });

  it('keeps to the length asked for and says how many scenes were left out', async () => {
    fake.reply = () => JSON.stringify({ ...ANSWER, scenes: [4, 2, 1, 5], endText: '' });
    const r = (await http.post(P()).set(as()).send({ maxSec: 12 }).expect(200)).body;
    expect(r.clips.map((c: { scene: number }) => c.scene)).toEqual([4, 2]);
    expect(r).toMatchObject({ dropped: 2, totalSec: 11 });
    expect(r.texts).toEqual([
      { text: ANSWER.startText, when: 'start', position: 'bottom', seconds: 3 },
    ]);
  });

  it('says so when the AI answers with something it cannot use, or fails', async () => {
    const calls = await count('ai.provider_calls');
    fake.reply = () => JSON.stringify({ ...ANSWER, scenes: [9] });
    const wrong = (await http.post(P()).set(as()).send({}).expect(502)).body.error;
    expect(wrong.code).toBe('DRAFT_AI_UNREADABLE');
    expect(wrong.message).toContain('cảnh 9 trong khi video có 5');
    fake.modes.a = '401';
    try {
      expect((await http.post(P()).set(as()).send({}).expect(502)).body.error.code).toBe(
        'DRAFT_AI_FAILED',
      );
    } finally {
      fake.modes.a = 'ok';
    }
    // The calls were made and are recorded; no proposal is written to the audit log for them.
    expect(await count('ai.provider_calls')).toBe(calls + 2);
    const [n] = await db`
      SELECT count(*)::int AS n FROM security.audit_logs
      WHERE action = 'content.media.assembly.drafted'`;
    expect(n!.n).toBe(3);
  });

  it('stops for the emergency stop and for a video that may not be used', async () => {
    const before = chats().length;
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    await http.post(P()).set(as()).send({}).expect(423);
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    await http
      .patch(`${C}/assets/${ids.video}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    expect((await http.post(P()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    await http
      .patch(`${C}/assets/${ids.video}`)
      .set(as())
      .send({ rightsStatus: 'owned' })
      .expect(200);
    expect(chats()).toHaveLength(before);
  });

  it('needs new descriptions once the video is analysed again', async () => {
    await analysed();
    expect((await http.post(P()).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SCENES_NOT_DESCRIBED',
    );
  });
});
