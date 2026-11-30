import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 56 (Media AI): dubbing. Every line of a ready subtitle is read aloud by the voice service
 * and laid at the time of its cue; the track is an audio item in draft that a video job can use.
 */
const OWNER = {
  email: 'owner56@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Lồng tiếng',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const RATE = 24000;

describe('Sprint 56 (e2e): a voice track that follows the subtitles', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let token: string;
  let tenantId: string;
  const fake = new FakeAi();
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { video: '', banned: '', sub: '', bannedSub: '', long: '', voice: '' };
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const srt = (cues: [string, string, string][]) =>
    cues.map(([a, b, text], i) => `${i + 1}\n${a} --> ${b}\n${text}\n`).join('\n');
  const importSub = async (assetId: string, file: string, language = 'vi') =>
    (
      await http
        .post(`${C}/assets/${assetId}/subtitles`)
        .set(as())
        .send({ mode: 'import', language, file })
        .expect(201)
    ).body.id as string;
  const dub = (id: string, body: object = {}) =>
    http.post(`${C}/subtitles/${id}/voiceover`).set(as()).send(body);
  const speeches = () => fake.requests.filter((r) => r.path.endsWith('/audio/speech'));

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.video = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Review cần câu`, 'r.mp4', mp4('a'))
    ).body.id;
    ids.banned = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Video cấm`, 'x.mp4', mp4('b'))
    ).body.id;
    // 10 letters take 0.5 s; the second line (24 letters, 1.2 s) has 1 s before the third.
    ids.sub = await importSub(
      ids.video,
      srt([
        ['00:00:01,000', '00:00:02,500', 'Xin chào!!'],
        ['00:00:03,000', '00:00:04,000', 'Đây là\ncần câu mới nhất.'],
        ['00:00:04,000', '00:00:06,000', 'Giá 199 nghìn'],
      ]),
    );
    ids.bannedSub = await importSub(ids.banned, srt([['00:00:00,000', '00:00:01,000', 'Chào']]));
    await http
      .patch(`${C}/assets/${ids.banned}`)
      .set(as())
      .send({ rightsStatus: 'restricted' })
      .expect(200);
    ids.long = await importSub(
      ids.video,
      srt(
        Array.from({ length: 41 }, (_, i): [string, string, string] => [
          `00:00:${String(i).padStart(2, '0')},000`,
          `00:00:${String(i).padStart(2, '0')},900`,
          'a'.repeat(299),
        ]),
      ),
    );
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
  });

  it('needs a voice provider, a usable video and a subtitle of a size it can read', async () => {
    expect((await dub(ids.sub).expect(400)).body.error.code).toBe('VOICE_NO_PROVIDER');
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-56' })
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
    await dub('00000000-0000-4000-8000-000000000001').expect(404);
    expect((await dub(ids.bannedSub).expect(400)).body.error.code).toBe('DUB_SOURCE_BLOCKED');
    expect((await dub(ids.long).expect(400)).body.error.code).toBe('DUB_TOO_LONG');
    await dub(ids.sub, { voice: 'robot' }).expect(400);
    await dub(ids.sub, { speed: 2 }).expect(400);
    expect(speeches()).toHaveLength(0);
  });

  it('reads every line on its own and lays it at its cue, as an audio item in draft', async () => {
    const r = (await dub(ids.sub).expect(201)).body;
    expect(r).toMatchObject({ voice: 'nova', lines: 3, chars: 47, hurried: 1, late: 0 });
    expect(r.title).toBe('Review cần câu · Lồng tiếng Tiếng Việt (Nova)');
    expect(r.costUsd).toBeCloseTo((47 * 15) / 1_000_000, 6);

    const sent = speeches();
    expect(sent).toHaveLength(3);
    expect(sent.map((s) => s.body.input).sort()).toEqual(
      ['Giá 199 nghìn', 'Xin chào!!', 'Đây là cần câu mới nhất.'].sort(),
    );
    for (const s of sent) {
      expect(s.body).toMatchObject({
        model: 'gpt-4o-mini-tts',
        voice: 'nova',
        response_format: 'pcm',
      });
      expect(s.headers.authorization).toBe('Bearer sk-fake-56');
    }
    // Much to say in one second: that line is asked for at a quicker pace.
    const second = sent.find((s) => s.body.input.startsWith('Đây là'))!;
    expect(second.body.instructions).toMatch(/nhanh hơn/);
    expect(sent.find((s) => s.body.input === 'Xin chào!!')!.body.instructions).not.toMatch(/nhanh/);

    const item = (await http.get(`${C}/items/${r.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'audio', status: 'draft', language: 'vi' });
    expect(item.tags).toEqual(expect.arrayContaining(['ai-voice', 'dub', 'nova']));
    const wav = (
      await http
        .get(`${C}/items/${r.itemId}/versions/1/file`)
        .set(as())
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200)
    ).body as Buffer;
    expect(wav.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(RATE);
    const loud = (sec: number) => Math.abs(wav.readInt16LE(44 + Math.round(sec * RATE) * 2)) > 0;
    const anyLoud = (from: number, to: number) => {
      for (let t = from; t < to; t += 0.001) if (loud(t)) return true;
      return false;
    };
    // Line 1: 1.0 to 1.5. Line 2: from 3.0, said faster to end before 4.0. Line 3: 4.0 to 4.65.
    expect(anyLoud(0, 0.95)).toBe(false);
    expect(anyLoud(1.02, 1.4)).toBe(true);
    expect(anyLoud(1.6, 2.95)).toBe(false);
    expect(anyLoud(3.02, 3.8)).toBe(true);
    expect(anyLoud(3.96, 3.99)).toBe(false);
    expect(anyLoud(4.02, 4.6)).toBe(true);
    expect(r.durationSec).toBeGreaterThan(4.6);
    expect(r.durationSec).toBeLessThan(4.8);

    const sql = admin();
    try {
      const [audit] = await sql`
        SELECT metadata FROM security.audit_logs
        WHERE action = 'content.dub.created' AND target_id = ${r.itemId}`;
      expect(audit!.metadata).toMatchObject({
        subtitleId: ids.sub,
        lines: 3,
        voice: 'nova',
        hurried: 1,
      });
      const calls = await sql`
        SELECT outcome, cost_usd FROM ai.provider_calls WHERE model = 'gpt-4o-mini-tts'`;
      expect(calls).toHaveLength(1);
      expect(calls[0]!.outcome).toBe('ok');
    } finally {
      await sql.end();
    }

    // The next automatic voice is a man's, and a chosen voice is used as asked.
    expect((await dub(ids.sub).expect(201)).body.voice).toBe('ash');
    expect(
      (await dub(ids.sub, { voice: 'coral', title: 'Bản nữ' }).expect(201)).body,
    ).toMatchObject({
      voice: 'coral',
      title: 'Bản nữ',
    });

    // A video job takes the track like any voice-over.
    await http
      .post(`${C}/assets/${ids.video}/process-video`)
      .set(as())
      .send({ presets: ['story'], voiceItemId: r.itemId, voiceMix: 'replace' })
      .expect(202);
    ids.voice = r.itemId;
  });

  it('cuts the gaps between the read lines only on a Worker that knows how', async () => {
    const agent = (k: string) => ({ 'X-Maris-Device': k });
    const CUT = ['diagnostics', 'media.video', 'media.video.silence_cut'];
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'MAY-DUNG', kind: 'media_worker' })
        .expect(201)
    ).body;
    const key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'MAY-DUNG' } })
        .expect(200)
    ).body.token as string;
    const beat = (capabilities: string[]) =>
      http
        .post('/api/v1/agent/heartbeat')
        .set(agent(key))
        .send({
          cpuPct: 10,
          ramUsedMb: 4000,
          ramTotalMb: 16000,
          diskUsedGb: 100,
          diskTotalGb: 500,
          gpus: [],
          cpuTempC: null,
          capabilities,
        })
        .expect(200);
    await beat(CUT);
    const claim = async (capabilities: string[]) =>
      (
        await http
          .post('/api/v1/agent/jobs/claim')
          .set(agent(key))
          .send({ capabilities })
          .expect(200)
      ).body.job;
    // The plain job of the test before goes first.
    const plain = await claim(CUT);
    expect(plain.input.cutSilence).toBe(false);
    const finish = (id: string) =>
      http
        .post(`/api/v1/agent/jobs/${id}/finish`)
        .set(agent(key))
        .send({ status: 'failed', errorCode: 'MEDIA_FAILED', errorMessage: 'Thử nghiệm' })
        .expect(200);
    await finish(plain.id);

    const job = (
      await http
        .post(`${C}/assets/${ids.video}/process-video`)
        .set(as())
        .send({ presets: ['story'], voiceItemId: ids.voice, voiceMix: 'replace', cutSilence: true })
        .expect(202)
    ).body;
    expect(job.waitingNote).toContain('cắt khoảng lặng khi có giọng đọc');
    // A worker from Sprint 57 cuts silence, but not under a voice.
    expect(await claim(CUT)).toBeNull();
    // The machine's worker is updated: it now reports the new feature.
    const VOICE = [...CUT, 'media.video.silence_cut_voice'];
    await beat(VOICE);
    expect(await claim(CUT)).toBeNull();
    const claimed = await claim(VOICE);
    expect(claimed.id).toBe(job.id);
    expect(claimed.input).toMatchObject({ cutSilence: true, voiceItemId: ids.voice });
    await finish(job.id);
  });

  it('saves nothing when the voice service fails', async () => {
    const before = (await http.get(`${C}/items?kind=audio&limit=200`).set(as()).expect(200)).body
      .length;
    fake.modes.a = '500';
    try {
      expect((await dub(ids.sub).expect(502)).body.error.code).toBe('VOICE_PROVIDER_ERROR');
    } finally {
      fake.modes.a = 'ok';
    }
    expect(
      (await http.get(`${C}/items?kind=audio&limit=200`).set(as()).expect(200)).body,
    ).toHaveLength(before);
    const sql = admin();
    try {
      const failed = await sql`SELECT 1 FROM ai.provider_calls WHERE outcome = 'error'`;
      expect(failed).toHaveLength(1);
    } finally {
      await sql.end();
    }
  });
});
