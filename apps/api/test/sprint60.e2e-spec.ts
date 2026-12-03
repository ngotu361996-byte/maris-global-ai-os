import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { LOCALIZATION_VOICES, localizeSchema, VOICE_AUTO, VOICES } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 60 (Media AI, agent "AI Phụ đề và Bản địa hóa"): one request makes a video ready for
 * another language. The speech becomes a subtitle on a worker, the AI translates it and a voice
 * reads the translation; the run goes from one step to the next by itself.
 */
const OWNER = {
  email: 'owner60@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Bản địa hóa',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);
const CAPS = ['diagnostics', 'media.video', 'media.transcribe'];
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
const SPEECH = {
  language: 'zh',
  languageProbability: 0.98,
  durationSec: 6,
  segments: [
    { start: 0.5, end: 2, text: '大家好' },
    { start: 2.5, end: 5.5, text: '这是最新的鱼竿' },
  ],
};

describe('Sprint 60: what a run may be asked', () => {
  it('reads with the voices of dubbing and starts with Vietnamese and a voice', () => {
    expect([...LOCALIZATION_VOICES]).toEqual([VOICE_AUTO, ...VOICES]);
    expect(localizeSchema.parse({})).toEqual({
      language: 'vi',
      dub: true,
      voice: 'auto',
      style: null,
      budgetUsd: 0.5,
      targetDeviceId: null,
    });
    expect(localizeSchema.safeParse({ language: 'xx' }).success).toBe(false);
    expect(localizeSchema.safeParse({ render: true }).success).toBe(false);
  });
});

describe('Sprint 60 (e2e): a video is made ready for another language in one run', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  /** What the fake AI answers to a translation prompt. */
  let translate: (prompt: string) => string = () =>
    '[1] Xin chào mọi người\n[2] Đây là cần câu mới nhất';
  let token = '';
  let memberToken = '';
  let memberRole = '';
  let tenantId = '';
  let key = '';
  const ids = { video: '', other: '', photo: '', speech: '', vi: '' };
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const agent = () => ({ 'X-Maris-Device': key });
  const C = '/api/v1/content';
  const L = (id = ids.video) => `${C}/assets/${id}/localize`;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions')).length;
  const speeches = () => fake.requests.filter((r) => r.path.endsWith('/audio/speech')).length;
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const claim = async () =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent())
        .send({ capabilities: CAPS })
        .expect(200)
    ).body.job;
  /** Reads the run until it is no longer in one of the given steps. */
  async function past(steps: string[], id = ids.video, ms = 20_000) {
    const until = Date.now() + ms;
    for (;;) {
      const r = (await http.get(L(id)).set(as()).expect(200)).body.localization;
      if (!steps.includes(r.status)) return r;
      if (Date.now() > until) throw new Error(`run stuck: ${JSON.stringify(r)}`);
      await sleep(100);
    }
  }
  const audits = async (action: string) =>
    (
      await db`
        SELECT metadata FROM security.audit_logs
        WHERE action = ${action} AND tenant_id = ${tenantId} ORDER BY created_at`
    ).map((r) => r.metadata as Record<string, unknown>);

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    fake.reply = (body) => {
      const user = body?.messages?.at(-1)?.content;
      return typeof user === 'string' && user.includes('Dịch phụ đề video')
        ? translate(user)
        : null;
    };
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-60' })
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
        defaultModel: 'm',
      })
      .expect(201);
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as {
      id: string;
      key: string;
    }[];
    memberRole = roles.find((x) => x.key === 'member')!.id;
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's60.member@example.com', roleId: memberRole })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
    ids.video = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Review cần câu`, 'r.mp4', mp4('a'))
    ).body.id;
    ids.other = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video im lặng`, 'x.mp4', mp4('b'))
    ).body.id;
    ids.photo = (await upload(`${C}/assets/upload?rightsStatus=owned`, 'anh.png', PNG)).body.id;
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

  it('is for people who may use AI, on a video or audio of this company', async () => {
    await http.post(L()).send({}).expect(401);
    await http.post(L()).set(as(memberToken)).send({}).expect(403);
    await http.post(L('00000000-0000-4000-8000-000000000000')).set(as()).send({}).expect(404);
    expect((await http.post(L(ids.photo)).set(as()).send({}).expect(400)).body.error.code).toBe(
      'SUBTITLE_NOT_MEDIA',
    );
    await http.post(L()).set(as()).send({ language: 'xx' }).expect(400);
    expect((await http.get(L()).set(as()).expect(200)).body).toEqual({ localization: null });
    // Someone who may use AI but not manage content cannot have a worker transcribe.
    await db`
      INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
      VALUES (${tenantId}, ${memberRole}, 'content.generate')`;
    const r = await http.post(L()).set(as(memberToken)).send({}).expect(403);
    expect(r.body.error.message).toContain('quyền quản lý nội dung');
    const [n] = await db`SELECT count(*)::int AS n FROM content.localizations`;
    expect(n!.n).toBe(0);
  });

  it('hears the speech, translates it and reads it, one step after the other', async () => {
    const started = (await http.post(L()).set(as()).send({}).expect(201)).body;
    expect(started).toMatchObject({
      assetId: ids.video,
      language: 'vi',
      dub: true,
      status: 'transcribing',
      note: 'Chờ máy Worker nhận việc nhận dạng lời nói',
      subtitleId: null,
      voiceItemId: null,
      errorMessage: null,
      createdByName: 'Chủ kênh',
    });
    ids.speech = started.speechSubtitleId;
    expect(ids.speech).toBeTruthy();
    expect((await audits('content.localization.started'))[0]).toMatchObject({
      assetId: ids.video,
      language: 'vi',
      dub: true,
      speechSubtitleId: null,
    });
    // One run at a time for a video.
    expect((await http.post(L()).set(as()).send({}).expect(409)).body.error.code).toBe(
      'LOCALIZE_RUNNING',
    );

    const job = await claim();
    expect(job).toMatchObject({ kind: 'media.transcribe' });
    expect(job.input).toMatchObject({ subtitleId: ids.speech, language: 'auto' });
    await http
      .post(`/api/v1/agent/jobs/${job.id}/transcript`)
      .set(agent())
      .send(SPEECH)
      .expect(200);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent())
      .send({ status: 'completed', result: {} })
      .expect(200);

    const done = await past(['transcribing', 'translating', 'dubbing']);
    expect(done).toMatchObject({
      status: 'ready',
      errorMessage: null,
      speechSubtitleId: ids.speech,
    });
    ids.vi = done.subtitleId;
    const sub = (await http.get(`${C}/subtitles/${ids.vi}`).set(as()).expect(200)).body;
    expect(sub).toMatchObject({
      language: 'vi',
      source: 'translation',
      fromId: ids.speech,
      status: 'ready',
    });
    expect(sub.cues).toEqual([
      { start: 0.5, end: 2, text: 'Xin chào mọi người' },
      { start: 2.5, end: 5.5, text: 'Đây là cần câu mới nhất' },
    ]);
    // The voice read each line of the translation; its track is an audio item in draft.
    expect(speeches()).toBe(2);
    const voice = (await http.get(`${C}/items/${done.voiceItemId}`).set(as()).expect(200)).body;
    expect(voice).toMatchObject({ kind: 'audio', status: 'draft' });
    expect(voice.tags).toEqual(expect.arrayContaining(['dub']));
    expect((await audits('content.localization.finished'))[0]).toMatchObject({
      assetId: ids.video,
      status: 'ready',
      subtitleId: ids.vi,
      voiceItemId: done.voiceItemId,
    });
  });

  it('uses the subtitles it already has when asked again', async () => {
    const asked = chats();
    const read = speeches();
    const r = (await http.post(L()).set(as()).send({ dub: false }).expect(201)).body;
    expect(r).toMatchObject({
      status: 'ready',
      speechSubtitleId: ids.speech,
      subtitleId: ids.vi,
      voiceItemId: null,
    });
    // The speech's own language needs no translation at all.
    const zh = (await http.post(L()).set(as()).send({ language: 'zh', dub: false }).expect(201))
      .body;
    expect(zh).toMatchObject({ status: 'ready', subtitleId: ids.speech });
    expect(chats()).toBe(asked);
    expect(speeches()).toBe(read);
    const [jobs] = await db`
      SELECT count(*)::int AS n FROM infra.worker_jobs WHERE kind = 'media.transcribe'`;
    expect(jobs!.n).toBe(1);
  });

  it('stops with the reason when the AI does not translate, and goes on when asked again', async () => {
    translate = () => 'Tôi không dịch được.';
    await http.post(L()).set(as()).send({ language: 'en' }).expect(201);
    const failed = await past(['transcribing', 'translating', 'dubbing']);
    expect(failed.status).toBe('failed');
    expect(failed.errorMessage).toContain('AI trả thiếu 2 trên 2 dòng');
    expect(failed.voiceItemId).toBeNull();

    translate = () => '[1] Hello everyone\n[2] This is the newest rod';
    await http.post(L()).set(as()).send({ language: 'en', voice: 'nova' }).expect(201);
    const done = await past(['transcribing', 'translating', 'dubbing']);
    expect(done.status).toBe('ready');
    const sub = (await http.get(`${C}/subtitles/${done.subtitleId}`).set(as()).expect(200)).body;
    expect(sub).toMatchObject({ language: 'en', fromId: ids.speech });
    expect(sub.cues[1].text).toBe('This is the newest rod');
    expect(done.voiceItemId).toBeTruthy();
  });

  it('stops with the reason when the voice cannot be made', async () => {
    fake.modes.a = '500';
    try {
      await http.post(L()).set(as()).send({ language: 'zh' }).expect(201);
      const failed = await past(['transcribing', 'translating', 'dubbing']);
      expect(failed).toMatchObject({ status: 'failed', subtitleId: ids.speech, voiceItemId: null });
      expect(failed.errorMessage).toContain('Lồng tiếng chưa được');
    } finally {
      fake.modes.a = 'ok';
    }
    const last = (await audits('content.localization.finished')).at(-1);
    expect(last).toMatchObject({ status: 'failed' });
  });

  it('stops when the worker cannot hear the video, and may be asked again', async () => {
    const started = (await http.post(L(ids.other)).set(as()).send({}).expect(201)).body;
    const job = await claim();
    expect(job.input).toMatchObject({ subtitleId: started.speechSubtitleId });
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent())
      .send({
        status: 'failed',
        errorCode: 'MEDIA_NO_AUDIO',
        errorMessage: 'Tệp này không có tiếng',
      })
      .expect(200);
    const failed = (await http.get(L(ids.other)).set(as()).expect(200)).body.localization;
    expect(failed).toMatchObject({ status: 'failed', errorMessage: 'Tệp này không có tiếng' });
    // A failed run does not hold the video.
    const again = (await http.post(L(ids.other)).set(as()).send({}).expect(201)).body;
    expect(again.status).toBe('transcribing');
    expect(again.id).not.toBe(started.id);
  });

  it('does not start during an emergency stop', async () => {
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    await http.post(L()).set(as()).send({}).expect(423);
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
  });
});
