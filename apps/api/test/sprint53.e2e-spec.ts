import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 53 (Media AI, Sprint B): subtitles. Speech of a usable video becomes timed text on a worker
 * with Media AI speech; an SRT file can be imported instead; people fix it by hand (the revision
 * guards against two saves at once); the AI translates it through an AI task; a video job prints it.
 */
const OWNER = {
  email: 'owner53@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Phụ đề',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);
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
const SRT = `1
00:00:01,000 --> 00:00:03,500
Xin chào các bạn

2
00:00:04,000 --> 00:00:06,000
<i>Hôm nay</i> giới thiệu
cần câu mới

3
bad line --> nope
bỏ qua
`;

describe('Sprint 53 (e2e): subtitles from speech, by hand and by AI translation', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  /** What the fake AI answers to a translation prompt (null: the default reply). */
  let translate: ((prompt: string) => string) | null = null;
  let token = '';
  let tenantId = '';
  let memberToken = '';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const agent = (key: string) => ({ 'X-Maris-Device': key });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  /** What each simulated worker says it can do, sent with its claims as a real worker does. */
  const said = new Map<string, string[]>();
  const claim = async (key: string) =>
    (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(key))
        .send({ capabilities: said.get(key) })
        .expect(200)
    ).body.job;
  const ids = {
    video: '',
    other: '',
    banned: '',
    photo: '',
    speech: '',
    job: '',
    imported: '',
    translated: '',
  };
  const W = { id: '', key: '' };

  async function device(name: string, caps: string[]) {
    const c = (
      await http.post('/api/v1/devices').set(as()).send({ name, kind: 'media_worker' }).expect(201)
    ).body;
    const p = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: name } })
        .expect(200)
    ).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat(caps)).expect(200);
    said.set(p.token as string, caps);
    return { id: c.device.id as string, key: p.token as string };
  }
  async function waitStatus(id: string, ms = 15_000) {
    const until = Date.now() + ms;
    for (;;) {
      const s = (await http.get(`${C}/subtitles/${id}`).set(as()).expect(200)).body;
      if (s.status !== 'translating') return s;
      if (Date.now() > until) throw new Error(`translation stuck: ${JSON.stringify(s)}`);
      await sleep(100);
    }
  }

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    fake.reply = (body) => {
      const user = body?.messages?.at(-1)?.content;
      if (typeof user !== 'string' || !user.includes('Dịch phụ đề video') || !translate)
        return null;
      return translate(user);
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
        .send({ name: 'fake.api_key', value: 'sk-fake-53' })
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
        defaultModel: 'A-model',
      })
      .expect(201);
    ids.video = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=Review cần câu`,
        'review.mp4',
        mp4('a'),
      )
    ).body.id;
    ids.other = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video khác`, 'khac.mp4', mp4('b'))
    ).body.id;
    ids.banned = (
      await upload(`${C}/assets/upload?rightsStatus=restricted`, 'cam.mp4', mp4('c'))
    ).body.id;
    ids.photo = (
      await upload(`${C}/assets/upload?rightsStatus=owned`, 'anh.png', png('d'))
    ).body.id;
    Object.assign(
      W,
      await device('SPEECH-01', [
        'diagnostics',
        'media.video',
        'media.video.subtitles',
        'media.transcribe',
      ]),
    );
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as {
      id: string;
      key: string;
    }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's53.member@example.com', roleId: roles.find((x) => x.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
  });

  afterAll(async () => {
    await fake.stop();
    await app.close();
    await db.end();
  });

  it('transcribes only a usable video or audio, for content.manage, through MARIS', async () => {
    const make = (id: string, body: object, t = token) =>
      http.post(`${C}/assets/${id}/subtitles`).set(as(t)).send(body);
    expect((await make(ids.photo, { mode: 'transcribe' }).expect(400)).body.error.code).toBe(
      'SUBTITLE_NOT_MEDIA',
    );
    expect((await make(ids.banned, { mode: 'transcribe' }).expect(400)).body.error.code).toBe(
      'MEDIA_RIGHTS_RESTRICTED',
    );
    await make(ids.video, { mode: 'transcribe', language: 'klingon' }).expect(400);
    await make(ids.video, { mode: 'speak' }).expect(400);
    await make(ids.video, { mode: 'transcribe' }, memberToken).expect(403);
    const direct = await http
      .post('/api/v1/worker-jobs')
      .set(as())
      .send({
        kind: 'media.transcribe',
        input: { subtitleId: ids.video, assetId: ids.video, language: 'vi' },
      })
      .expect(400);
    expect(direct.body.error.code).toBe('JOB_KIND_INTERNAL');

    const s = (await make(ids.video, { mode: 'transcribe' }).expect(201)).body;
    ids.speech = s.id;
    ids.job = s.job.id;
    expect(s).toMatchObject({
      assetId: ids.video,
      source: 'speech',
      status: 'transcribing',
      language: null,
      cueCount: 0,
      revision: 1,
      createdByName: 'Chủ kênh',
      job: { status: 'queued' },
    });
    const list = (
      await http.get(`${C}/assets/${ids.video}/subtitles`).set(as(memberToken)).expect(200)
    ).body;
    expect(list.subtitles.map((x: { id: string }) => x.id)).toEqual([ids.speech]);
    expect(list.workers).toEqual([{ id: W.id, name: 'SPEECH-01', online: true }]);
  });

  it('the worker reads only that file, and its timed text becomes readable cues', async () => {
    const job = await claim(W.key);
    expect(job).toMatchObject({
      id: ids.job,
      kind: 'media.transcribe',
      input: { subtitleId: ids.speech, assetId: ids.video, language: 'auto' },
    });
    await http
      .get(`/api/v1/agent/jobs/${ids.job}/files/${ids.video}`)
      .set(agent(W.key))
      .expect(200);
    await http
      .get(`/api/v1/agent/jobs/${ids.job}/files/${ids.other}`)
      .set(agent(W.key))
      .expect(404);
    const T = `/api/v1/agent/jobs/${ids.job}/transcript`;
    await http
      .post(T)
      .set(agent('sai-khoa'))
      .send({ language: 'vi', durationSec: 9, segments: [] })
      .expect(401);
    await http.post(T).set(agent(W.key)).send({ language: 'vi', segments: 'x' }).expect(400);
    const long =
      'Chào mừng các bạn đến với kênh câu cá MARIS, hôm nay chúng ta cùng xem chiếc cần câu mới nhất năm nay';
    const r = (
      await http
        .post(T)
        .set(agent(W.key))
        .send({
          language: 'vi',
          languageProbability: 0.97,
          durationSec: 12.5,
          segments: [
            { start: 0.5, end: 6.5, text: long },
            { start: 7, end: 7.5, text: '   ' },
            { start: 8, end: 10, text: ' Giá chỉ 499.000 đồng. ' },
          ],
        })
        .expect(200)
    ).body;
    expect(r).toEqual({ subtitleId: ids.speech, cues: 3, duplicate: false });
    expect(
      (
        await http
          .post(T)
          .set(agent(W.key))
          .send({ language: 'vi', durationSec: 1, segments: [] })
          .expect(200)
      ).body.duplicate,
    ).toBe(true);
    const s = (await http.get(`${C}/subtitles/${ids.speech}`).set(as()).expect(200)).body;
    expect(s).toMatchObject({
      status: 'ready',
      language: 'vi',
      detectedLanguage: 'vi',
      cueCount: 3,
      durationSec: 10,
    });
    expect(s.title).toBe('Review cần câu · Phụ đề Tiếng Việt');
    // The long segment is split at a break, its time shared by length.
    expect(s.cues[0].start).toBe(0.5);
    expect(s.cues[1].end).toBe(6.5);
    expect(s.cues[0].text + ' ' + s.cues[1].text).toBe(long);
    expect(s.cues[0].text.length).toBeLessThanOrEqual(84);
    expect(s.cues[2]).toEqual({ start: 8, end: 10, text: 'Giá chỉ 499.000 đồng.' });
    await http
      .post(`/api/v1/agent/jobs/${ids.job}/finish`)
      .set(agent(W.key))
      .send({ status: 'completed', result: {} })
      .expect(200);
    const audit =
      await db`SELECT action FROM security.audit_logs WHERE target_id = ${ids.speech} ORDER BY created_at`;
    expect(audit.map((a) => a.action)).toEqual([
      'content.subtitle.transcribe_requested',
      'content.subtitle.transcribed',
    ]);
  });

  it('imports an SRT file and gives it back as SRT or WebVTT', async () => {
    const make = (body: object) =>
      http.post(`${C}/assets/${ids.video}/subtitles`).set(as()).send(body);
    expect(
      (await make({ mode: 'import', language: 'vi', file: 'không phải phụ đề' }).expect(400)).body
        .error.code,
    ).toBe('SUBTITLE_FILE_INVALID');
    await make({ mode: 'import', file: SRT }).expect(400);
    const s = (await make({ mode: 'import', language: 'vi', file: SRT }).expect(201)).body;
    ids.imported = s.id;
    expect(s).toMatchObject({ source: 'import', status: 'ready', language: 'vi', cueCount: 2 });
    expect(s.cues).toEqual([
      { start: 1, end: 3.5, text: 'Xin chào các bạn' },
      { start: 4, end: 6, text: 'Hôm nay giới thiệu\ncần câu mới' },
    ]);
    const srt = await http
      .get(`${C}/subtitles/${ids.imported}/file?format=srt`)
      .set(as())
      .expect(200);
    expect(srt.headers['content-disposition']).toContain('attachment');
    expect(srt.headers['content-disposition']).toContain('.srt');
    expect(srt.text ?? srt.body.toString()).toBe(
      '1\n00:00:01,000 --> 00:00:03,500\nXin chào các bạn\n\n2\n00:00:04,000 --> 00:00:06,000\nHôm nay giới thiệu\ncần câu mới\n',
    );
    const vtt = await http
      .get(`${C}/subtitles/${ids.imported}/file?format=vtt`)
      .set(as())
      .buffer(true)
      .expect(200);
    expect(vtt.text ?? vtt.body.toString()).toMatch(
      /^WEBVTT\n\n00:00:01\.000 --> 00:00:03\.500\nXin chào các bạn\n/,
    );
    await http.get(`${C}/subtitles/${ids.imported}/file?format=docx`).set(as()).expect(400);
  });

  it('hand edits keep the cues valid and refuse to overwrite a newer save', async () => {
    const P = `${C}/subtitles/${ids.imported}`;
    await http.patch(P).set(as(memberToken)).send({ revision: 1, title: 'x' }).expect(403);
    await http
      .patch(P)
      .set(as())
      .send({ revision: 1, cues: [{ start: 3, end: 2, text: 'ngược' }] })
      .expect(400);
    await http
      .patch(P)
      .set(as())
      .send({
        revision: 1,
        cues: [
          { start: 5, end: 6, text: 'b' },
          { start: 1, end: 2, text: 'a' },
        ],
      })
      .expect(400);
    await http
      .patch(P)
      .set(as())
      .send({ revision: 1, cues: [{ start: 1, end: 2, text: '   ' }] })
      .expect(400);
    const edited = (
      await http
        .patch(P)
        .set(as())
        .send({
          revision: 1,
          title: 'Phụ đề đã sửa',
          cues: [
            { start: 1, end: 3.5, text: 'Xin chào cả nhà' },
            { start: 4, end: 6, text: 'Cần câu mới' },
          ],
        })
        .expect(200)
    ).body;
    expect(edited).toMatchObject({
      title: 'Phụ đề đã sửa',
      revision: 2,
      cueCount: 2,
      updatedByName: 'Chủ kênh',
    });
    const stale = await http.patch(P).set(as()).send({ revision: 1, title: 'cũ' }).expect(409);
    expect(stale.body.error.code).toBe('SUBTITLE_CHANGED');
    // A long subtitle (well over 100 kB of JSON) is accepted.
    const many = Array.from({ length: 2000 }, (_, i) => ({
      start: i * 3,
      end: i * 3 + 2,
      text: `Dòng phụ đề số ${i + 1} của video hướng dẫn câu cá`,
    }));
    const big = (await http.patch(P).set(as()).send({ revision: 2, cues: many }).expect(200)).body;
    expect(big).toMatchObject({ revision: 3, cueCount: 2000 });
    const back = (
      await http.patch(P).set(as()).send({ revision: 3, cues: edited.cues }).expect(200)
    ).body;
    expect(back.revision).toBe(4);
  });

  it('the AI translates through an AI task, keeping the times', async () => {
    const T = (id: string, body: object, t = token) =>
      http.post(`${C}/subtitles/${id}/translate`).set(as(t)).send(body);
    expect((await T(ids.imported, { language: 'vi' }).expect(400)).body.error.code).toBe(
      'SUBTITLE_SAME_LANGUAGE',
    );
    await T(ids.imported, { language: 'en' }, memberToken).expect(403);
    await T(ids.imported, { language: 'xx' }).expect(400);
    let asked = '';
    translate = (prompt) => {
      asked = prompt;
      return 'Đây là bản dịch:\n[1] Hello everyone\n[2] A new fishing rod\n';
    };
    const started = (await T(ids.imported, { language: 'en', budgetUsd: 0.3 }).expect(201)).body;
    ids.translated = started.id;
    expect(started).toMatchObject({
      source: 'translation',
      status: 'translating',
      language: 'en',
      fromId: ids.imported,
    });
    expect(started.aiTaskId).toBeTruthy();
    const done = await waitStatus(ids.translated);
    expect(done).toMatchObject({
      status: 'ready',
      cueCount: 2,
      title: 'Review cần câu · Phụ đề Tiếng Anh',
    });
    expect(done.cues).toEqual([
      { start: 1, end: 3.5, text: 'Hello everyone' },
      { start: 4, end: 6, text: 'A new fishing rod' },
    ]);
    expect(asked).toContain('từ Tiếng Việt sang Tiếng Anh');
    expect(asked).toContain('[1] Xin chào cả nhà\n[2] Cần câu mới');
    const [task] =
      await db`SELECT status, subtitle_id, approved_by IS NOT NULL AS approved FROM ai.tasks WHERE id = ${done.aiTaskId}`;
    expect(task).toMatchObject({
      status: 'completed',
      subtitle_id: ids.translated,
      approved: true,
    });
    const calls =
      await db`SELECT count(*)::int AS n FROM ai.provider_calls WHERE task_id = ${done.aiTaskId}`;
    expect(calls[0]!.n).toBeGreaterThan(0);

    // A line the AI left out keeps its source text and is named, so a person can fix it by hand;
    // other numbering styles of the answer are read too.
    translate = () => '**[1]** Bonjour à tous';
    const partial = await waitStatus(
      (await T(ids.imported, { language: 'fr' }).expect(201)).body.id,
    );
    expect(partial).toMatchObject({ status: 'ready', cueCount: 2 });
    expect(partial.errorMessage).toContain('bỏ sót 1 trên 2 dòng (dòng 2)');
    const pd = (await http.get(`${C}/subtitles/${partial.id}`).set(as()).expect(200)).body;
    expect(pd.cues[0].text).toBe('Bonjour à tous');
    expect(pd.cues[1].text).toBe('Cần câu mới');
    const fixed = (
      await http
        .patch(`${C}/subtitles/${partial.id}`)
        .set(as())
        .send({
          revision: pd.revision,
          cues: [pd.cues[0], { ...pd.cues[1], text: 'Une nouvelle canne' }],
        })
        .expect(200)
    ).body;
    expect(fixed.errorMessage).toBeNull();
    await http.delete(`${C}/subtitles/${partial.id}`).set(as()).expect(200);

    // An answer that is not a translation fails with the reason; nothing is half saved.
    translate = () => 'Je ne peux pas traduire cela.';
    const bad = (await T(ids.imported, { language: 'fr' }).expect(201)).body;
    const failed = await waitStatus(bad.id);
    expect(failed).toMatchObject({ status: 'failed', cueCount: 0 });
    expect(failed.errorMessage).toContain('thiếu 2 trên 2');
    translate = null;
    await http.delete(`${C}/subtitles/${bad.id}`).set(as()).expect(200);
  });

  it('a video job prints a ready subtitle of the same video, which its worker can read', async () => {
    const V = `${C}/assets/${ids.video}/process-video`;
    const other = (
      await http
        .post(`${C}/assets/${ids.other}/subtitles`)
        .set(as())
        .send({ mode: 'import', language: 'vi', file: SRT })
        .expect(201)
    ).body.id;
    const refused = await http
      .post(V)
      .set(as())
      .send({ presets: ['story'], subtitleId: other })
      .expect(400);
    expect(refused.body.error.code).toBe('MEDIA_SUBTITLE_INVALID');
    await http
      .post(V)
      .set(as())
      .send({ presets: ['story'], subtitleId: ids.imported, subtitleStyle: { size: 'huge' } })
      .expect(400);
    const job = (
      await http
        .post(V)
        .set(as())
        .send({
          presets: ['story'],
          subtitleId: ids.translated,
          subtitleStyle: { size: 'large', position: 'top' },
        })
        .expect(202)
    ).body;
    const claimed = await claim(W.key);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).toMatchObject({
      subtitleId: ids.translated,
      subtitleStyle: { size: 'large', position: 'top' },
    });
    const cues = (
      await http.get(`/api/v1/agent/jobs/${job.id}/subtitle`).set(agent(W.key)).expect(200)
    ).body.cues;
    expect(cues.map((c: { text: string }) => c.text)).toEqual([
      'Hello everyone',
      'A new fishing rod',
    ]);
    await http.get(`/api/v1/agent/jobs/${ids.job}/subtitle`).set(agent(W.key)).expect(403);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(W.key))
      .send({ status: 'completed', result: {} })
      .expect(200);
    await http.get(`/api/v1/agent/jobs/${job.id}/subtitle`).set(agent(W.key)).expect(403);
  });

  it('a stopped transcription shows as failed and runs again; deleting stops it', async () => {
    const s = (
      await http
        .post(`${C}/assets/${ids.video}/subtitles`)
        .set(as())
        .send({ mode: 'transcribe', language: 'en' })
        .expect(201)
    ).body;
    await http.post(`${C}/subtitles/${s.id}/retry`).set(as()).expect(409);
    const job = await claim(W.key);
    expect(job.input).toMatchObject({ subtitleId: s.id, language: 'en' });
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(W.key))
      .send({
        status: 'failed',
        errorCode: 'MEDIA_NO_AUDIO',
        errorMessage: 'Tệp này không có tiếng',
      })
      .expect(200);
    const failed = (await http.get(`${C}/subtitles/${s.id}`).set(as()).expect(200)).body;
    expect(failed).toMatchObject({
      status: 'failed',
      errorMessage: 'Tệp này không có tiếng',
      language: 'en',
    });
    const again = (await http.post(`${C}/subtitles/${s.id}/retry`).set(as()).expect(200)).body;
    expect(again.status).toBe('transcribing');
    expect(again.job.id).not.toBe(job.id);
    await http.delete(`${C}/subtitles/${s.id}`).set(as(memberToken)).expect(403);
    await http.delete(`${C}/subtitles/${s.id}`).set(as()).expect(200);
    await http.get(`${C}/subtitles/${s.id}`).set(as()).expect(404);
    const [j] =
      await db`SELECT status, cancel_requested FROM infra.worker_jobs WHERE id = ${again.job.id}`;
    expect(j!.status === 'cancelled' || j!.cancel_requested).toBe(true);
    // Deleting the source of a translation keeps the translation.
    await http.delete(`${C}/subtitles/${ids.imported}`).set(as()).expect(200);
    expect(
      (await http.get(`${C}/subtitles/${ids.translated}`).set(as()).expect(200)).body.fromId,
    ).toBeNull();
  });
});
