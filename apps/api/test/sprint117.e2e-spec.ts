import type { INestApplication } from '@nestjs/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { ELEVENLABS, localizeSchema, VOICE_INFO } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 117 (Media AI): two voices of ElevenLabs, a lively young woman and a confident young man,
 * asked for by the owner. The key is a secret of a fixed name; the voice id is the tenant's own
 * when it keeps one in the Secret Vault. No OpenAI provider is needed and any language is read.
 */
const OWNER = {
  email: 'owner117@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Giọng Hay',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);

/** A stand-in for ElevenLabs: keeps what it was sent and answers with a little sound. */
class FakeEleven {
  readonly requests: {
    path: string;
    headers: IncomingHttpHeaders;
    body: Record<string, unknown>;
  }[] = [];
  status = 200;
  detail: unknown = null;
  busy = 0;
  /** A model this account is not offered. */
  refuseModel = '';
  private server!: Server;
  baseUrl = '';
  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        this.requests.push({ path: req.url ?? '', headers: req.headers, body });
        if (this.refuseModel && body.model_id === this.refuseModel) {
          res.statusCode = 400;
          res.setHeader('content-type', 'application/json');
          return res.end(
            JSON.stringify({
              detail: { status: 'model_not_found', message: 'A model with this ID does not exist' },
            }),
          );
        }
        if (this.busy > 0) {
          this.busy--;
          res.statusCode = 429;
          return res.end();
        }
        if (this.status !== 200) {
          res.statusCode = this.status;
          res.setHeader('content-type', 'application/json');
          return res.end(JSON.stringify({ detail: this.detail }));
        }
        if ((req.url ?? '').includes('output_format=pcm_24000')) {
          // 0.1 s of silence, a tone of 0.05 s for each letter, 0.1 s of silence.
          const n = Math.round(String(body.text).length * 0.05 * 24000);
          const pcm = Buffer.alloc((4800 + n) * 2);
          for (let i = 0; i < n; i++)
            pcm.writeInt16LE(
              Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / 24000)),
              (2400 + i) * 2,
            );
          res.setHeader('content-type', 'audio/pcm');
          return res.end(pcm);
        }
        res.setHeader('content-type', 'audio/mpeg');
        res.end(
          Buffer.concat([
            Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'),
            Buffer.from('el'),
          ]),
        );
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }
}

describe('Sprint 117 (e2e): voices of ElevenLabs', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const eleven = new FakeEleven();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { script: '', english: '', video: '', sub: '' };
  const speak = (id: string, body: object = {}) =>
    http.post(`${C}/items/${id}/voiceover`).set(as()).send(body);
  const dub = (id: string, body: object = {}) =>
    http.post(`${C}/subtitles/${id}/voiceover`).set(as()).send(body);
  const secret = (name: string, value: string) =>
    http.post('/api/v1/secrets').set(as()).send({ name, value }).expect(201);
  const TEXT = 'Máy câu Golf DC, phanh kép, lực xả 8 kg. Nhắn tin ngay nhé!';

  beforeAll(async () => {
    await resetDatabase();
    await eleven.start();
    app = await startApp({
      AI_ALLOW_PRIVATE_URLS: 'true',
      AI_RETRY_BASE_MS: '1',
      ELEVENLABS_URL: `${eleven.baseUrl}/`,
    });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const text = async (title: string, body: string, language: string) =>
      (
        await http
          .post(`${C}/items`)
          .set(as())
          .send({ title, kind: 'text', body, language })
          .expect(201)
      ).body.id as string;
    ids.script = await text('Kịch bản máy câu', TEXT, 'vi');
    ids.english = await text('Reel script', 'A smooth reel with a double brake.', 'en');
    ids.video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Review máy câu`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'r.mp4')
        .send(mp4('e'))
        .expect(201)
    ).body.id;
    ids.sub = (
      await http
        .post(`${C}/assets/${ids.video}/subtitles`)
        .set(as())
        .send({
          mode: 'import',
          language: 'vi',
          file: '1\n00:00:01,000 --> 00:00:02,500\nXin chào!\n\n2\n00:00:03,000 --> 00:00:05,000\nMáy câu rất êm\n',
        })
        .expect(201)
    ).body.id;
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await eleven.stop();
    await db.end();
  });

  it('needs the ElevenLabs key, and no OpenAI provider', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    expect(await code(speak(ids.script, { voice: 'eleven-nu' }))).toBe('VOICE_NO_ELEVENLABS_KEY');
    expect(await code(dub(ids.sub, { voice: 'eleven-nam' }))).toBe('VOICE_NO_ELEVENLABS_KEY');
    expect(await code(speak(ids.script, { voice: 'nova' }))).toBe('VOICE_NO_PROVIDER');
    // Any language, and in a one-run localization too.
    expect(localizeSchema.safeParse({ language: 'zh', voice: 'eleven-nu' }).success).toBe(true);
    expect(eleven.requests).toHaveLength(0);
  });

  it('reads a text with the default voice as a new audio item, in any language', async () => {
    await secret('elevenlabs.api_key', 'el-key-117');
    const r = (await speak(ids.script, { voice: 'eleven-nu' }).expect(201)).body;
    expect(r).toMatchObject({ voice: 'eleven-nu', chars: TEXT.length });
    expect(r.title).toBe('Kịch bản máy câu · Giọng đọc ElevenLabs-nữ');
    expect(r.costUsd).toBeCloseTo((TEXT.length * ELEVENLABS.usdPerMillionChars) / 1_000_000, 6);
    const sent = eleven.requests.at(-1)!;
    expect(sent.path).toBe(
      `/v1/text-to-speech/${VOICE_INFO['eleven-nu'].eleven!.id}?output_format=mp3_44100_128`,
    );
    expect(sent.headers['xi-api-key']).toBe('el-key-117');
    expect(sent.headers.authorization).toBeUndefined();
    expect(sent.body).toEqual({
      text: TEXT,
      model_id: 'eleven_v4',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    });
    const item = (await http.get(`${C}/items/${r.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'audio', status: 'draft' });
    expect(item.tags.sort()).toEqual(['ai-voice', 'eleven-nu']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.voiceover.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      providerId: null,
      model: 'elevenlabs-eleven_v4',
      voice: 'eleven-nu',
    });
    // English is read too.
    await speak(ids.english, { voice: 'eleven-nam' }).expect(201);
    expect(eleven.requests.at(-1)!.path).toContain(VOICE_INFO['eleven-nam'].eleven!.id);
    // An English voice of the default library is used as it is, with no voice id of the tenant.
    await speak(ids.english, { voice: 'eleven-en-brian' }).expect(201);
    expect(eleven.requests.at(-1)!.path).toBe(
      '/v1/text-to-speech/nPczCjzI2devNBz1zQrb?output_format=mp3_44100_128',
    );
  });

  it('dubs with the tenant own voice id, waiting out a busy answer', async () => {
    await secret('elevenlabs.voice_nam', '  VnVoiceId123  ');
    eleven.requests.length = 0;
    eleven.busy = 1;
    const r = (await dub(ids.sub, { voice: 'eleven-nam' }).expect(201)).body;
    expect(r).toMatchObject({ voice: 'eleven-nam', lines: 2 });
    expect(eleven.requests).toHaveLength(3);
    for (const s of eleven.requests)
      expect(s.path).toBe('/v1/text-to-speech/VnVoiceId123?output_format=pcm_24000');
  });

  it('says why when ElevenLabs refuses, and makes no item', async () => {
    const [before] = await db`SELECT count(*)::int AS n FROM content.items`;
    eleven.status = 401;
    eleven.detail = { status: 'invalid_api_key', message: 'Invalid API key' };
    const denied = (await speak(ids.script, { voice: 'eleven-nu' }).expect(502)).body.error;
    expect(denied.code).toBe('VOICE_PROVIDER_ERROR');
    expect(denied.message).toContain('ElevenLabs từ chối key');
    eleven.detail = { status: 'quota_exceeded', message: 'This request exceeds your quota.' };
    const quota = (await speak(ids.script, { voice: 'eleven-nu' }).expect(502)).body.error;
    expect(quota.message).toContain('hết ký tự');
    eleven.status = 404;
    eleven.detail = { status: 'voice_not_found', message: 'Voice not found' };
    const lost = (await speak(ids.script, { voice: 'eleven-nam' }).expect(502)).body.error;
    expect(lost.message).toContain('không tìm thấy giọng VnVoiceId123');
    eleven.status = 200;
    const [after] = await db`SELECT count(*)::int AS n FROM content.items`;
    expect(after!.n).toBe(before!.n);
  });

  it('falls back to the older model when the newer one is refused, and keeps to it', async () => {
    eleven.refuseModel = 'eleven_v4';
    eleven.requests.length = 0;
    const r = (await speak(ids.script, { voice: 'eleven-nu' }).expect(201)).body;
    expect(eleven.requests.map((q) => q.body.model_id)).toEqual(['eleven_v4', 'eleven_v3']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.voiceover.created' AND target_id = ${r.itemId}`;
    expect(audit!.metadata).toMatchObject({ model: 'elevenlabs-eleven_v3' });
    await speak(ids.script, { voice: 'eleven-nu' }).expect(201);
    expect(eleven.requests.at(-1)!.body.model_id).toBe('eleven_v3');
  });
});
