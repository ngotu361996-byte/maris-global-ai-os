import type { INestApplication } from '@nestjs/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { azureSsml, localizeSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 80 (Media AI): Vietnamese voices of Azure Speech for voice-overs and dubbing. The key is
 * a secret of a fixed name; the text goes to Azure as SSML and the sound comes back. No OpenAI
 * provider is needed for these voices, and they read Vietnamese only.
 */
const OWNER = {
  email: 'owner80@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Giọng Việt',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);

/** A stand-in for Azure Speech: keeps what it was sent and answers with a little sound. */
class FakeAzure {
  readonly requests: { path: string; headers: IncomingHttpHeaders; body: string }[] = [];
  /** Refuse with this status; `busy` requests are refused with 429 before one is taken. */
  status = 200;
  busy = 0;
  private server!: Server;
  baseUrl = '';
  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        this.requests.push({ path: req.url ?? '', headers: req.headers, body });
        if (this.busy > 0) {
          this.busy--;
          res.statusCode = 429;
          return res.end();
        }
        if (this.status !== 200) {
          res.statusCode = this.status;
          return res.end();
        }
        if (req.headers['x-microsoft-outputformat'] === 'raw-24khz-16bit-mono-pcm') {
          // 0.1 s of silence, a tone of 0.05 s for each letter of the SSML's text, 0.1 s of silence.
          const letters = body.replace(/<[^>]+>/g, '').length;
          const n = Math.round(letters * 0.05 * 24000);
          const pcm = Buffer.alloc((4800 + n) * 2);
          for (let i = 0; i < n; i++)
            pcm.writeInt16LE(
              Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / 24000)),
              (2400 + i) * 2,
            );
          res.setHeader('content-type', 'audio/basic');
          return res.end(pcm);
        }
        res.setHeader('content-type', 'audio/mpeg');
        res.end(
          Buffer.concat([
            Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'),
            Buffer.from('az'),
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

describe('Sprint 80 (e2e): Vietnamese voices of Azure Speech', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const azure = new FakeAzure();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { script: '', english: '', video: '', sub: '', zhSub: '' };
  const speak = (id: string, body: object = {}) =>
    http.post(`${C}/items/${id}/voiceover`).set(as()).send(body);
  const dub = (id: string, body: object = {}) =>
    http.post(`${C}/subtitles/${id}/voiceover`).set(as()).send(body);
  const srt = (cues: [string, string, string][]) =>
    cues.map(([a, b, text], i) => `${i + 1}\n${a} --> ${b}\n${text}\n`).join('\n');
  const TEXT = 'Phao câu "Nano" <đuôi lớn> & nhạy, giá 39 nghìn.';

  beforeAll(async () => {
    await resetDatabase();
    await azure.start();
    app = await startApp({
      AI_ALLOW_PRIVATE_URLS: 'true',
      AI_RETRY_BASE_MS: '1',
      AZURE_SPEECH_URL: `${azure.baseUrl}/`,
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
    ids.script = await text('Kịch bản phao câu', TEXT, 'vi');
    ids.english = await text('Float script', 'A sensitive float for 39 thousand.', 'en');
    ids.video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Review phao`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'r.mp4')
        .send(mp4('a'))
        .expect(201)
    ).body.id;
    const sub = async (language: string, file: string) =>
      (
        await http
          .post(`${C}/assets/${ids.video}/subtitles`)
          .set(as())
          .send({ mode: 'import', language, file })
          .expect(201)
      ).body.id as string;
    ids.sub = await sub(
      'vi',
      srt([
        ['00:00:01,000', '00:00:02,500', 'Xin chào!!'],
        ['00:00:03,000', '00:00:05,000', 'Phao rất nhạy'],
        ['00:00:06,000', '00:00:08,000', 'Giá 39 nghìn'],
      ]),
    );
    ids.zhSub = await sub('zh', srt([['00:00:01,000', '00:00:02,000', '你好']]));
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await azure.stop();
    await db.end();
  });

  it('writes the request Azure takes, with the text made safe and the pace as a rate', () => {
    expect(azureSsml('vi-VN-HoaiMyNeural', 'Giá <39> & "rẻ"')).toBe(
      '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="vi-VN-HoaiMyNeural">Giá &lt;39&gt; &amp; &quot;rẻ&quot;</voice></speak>',
    );
    expect(azureSsml('v', 'a', 1.25)).toContain('<prosody rate="+25%">a</prosody>');
    expect(azureSsml('v', 'a', 0.8)).toContain('<prosody rate="-20%">a</prosody>');
    // One-run localization takes these voices for Vietnamese only.
    expect(localizeSchema.safeParse({ language: 'vi', voice: 'azure-hoaimy' }).success).toBe(true);
    expect(localizeSchema.safeParse({ language: 'zh', voice: 'azure-hoaimy' }).success).toBe(false);
    expect(
      localizeSchema.safeParse({ language: 'zh', voice: 'azure-hoaimy', dub: false }).success,
    ).toBe(true);
  });

  it('needs the Azure key and Vietnamese text, and no OpenAI provider', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    expect(await code(speak(ids.script, { voice: 'azure-hoaimy' }))).toBe('VOICE_NO_AZURE_KEY');
    expect(await code(dub(ids.sub, { voice: 'azure-namminh' }))).toBe('VOICE_NO_AZURE_KEY');
    // The other voices still ask for the OpenAI provider.
    expect(await code(speak(ids.script, { voice: 'nova' }))).toBe('VOICE_NO_PROVIDER');
    expect(await code(speak(ids.script))).toBe('VOICE_NO_PROVIDER');
    await http
      .post('/api/v1/secrets')
      .set(as())
      .send({ name: 'azure.speech_key', value: 'azure-key-80' })
      .expect(201);
    expect(await code(speak(ids.english, { voice: 'azure-hoaimy' }))).toBe('VOICE_LANGUAGE');
    expect(await code(dub(ids.zhSub, { voice: 'azure-hoaimy' }))).toBe('VOICE_LANGUAGE');
    await speak(ids.script, { voice: 'azure-someone' }).expect(400);
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(speak(ids.script, { voice: 'azure-hoaimy' }), 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(azure.requests).toHaveLength(0);
  });

  it('reads a text with an Azure voice as a new audio item in draft', async () => {
    const r = (await speak(ids.script, { voice: 'azure-hoaimy', speed: 1.2 }).expect(201)).body;
    expect(r).toMatchObject({ voice: 'azure-hoaimy', speed: 1.2, chars: TEXT.length });
    expect(r.title).toBe('Kịch bản phao câu · Giọng đọc HoaiMy');
    expect(r.costUsd).toBeCloseTo((TEXT.length * 15) / 1_000_000, 6);

    expect(azure.requests).toHaveLength(1);
    const sent = azure.requests[0]!;
    expect(sent.path).toBe('/cognitiveservices/v1');
    expect(sent.headers['ocp-apim-subscription-key']).toBe('azure-key-80');
    expect(sent.headers.authorization).toBeUndefined();
    expect(sent.headers['content-type']).toBe('application/ssml+xml');
    expect(sent.headers['x-microsoft-outputformat']).toBe('audio-24khz-96kbitrate-mono-mp3');
    expect(sent.body).toBe(azureSsml('vi-VN-HoaiMyNeural', TEXT, 1.2));

    const item = (await http.get(`${C}/items/${r.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'audio', status: 'draft', language: 'vi' });
    expect(item.tags.sort()).toEqual(['ai-voice', 'azure-hoaimy']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.voiceover.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      fromItemId: ids.script,
      providerId: null,
      model: 'azure-neural-tts',
      voice: 'azure-hoaimy',
      chars: TEXT.length,
    });
    // Azure has no provider row, so nothing goes into the AI call records.
    const [n] = await db`SELECT count(*)::int AS n FROM ai.provider_calls`;
    expect(n!.n).toBe(0);
  });

  it('dubs a Vietnamese subtitle line by line, waiting out a busy answer', async () => {
    azure.requests.length = 0;
    azure.busy = 2;
    const r = (await dub(ids.sub, { voice: 'azure-namminh' }).expect(201)).body;
    expect(r).toMatchObject({ voice: 'azure-namminh', lines: 3, chars: 35 });
    expect(r.title).toBe('Review phao · Lồng tiếng Tiếng Việt (NamMinh)');
    expect(r.durationSec).toBeGreaterThan(6);
    // Three lines and two refusals that were tried again.
    expect(azure.requests).toHaveLength(5);
    for (const s of azure.requests) {
      expect(s.headers['x-microsoft-outputformat']).toBe('raw-24khz-16bit-mono-pcm');
      expect(s.body).toContain('<voice name="vi-VN-NamMinhNeural">');
    }
    expect(
      azure.requests
        .map((s) => s.body.replace(/<[^>]+>/g, ''))
        .filter((t, i, all) => all.indexOf(t) === i)
        .sort(),
    ).toEqual(['Giá 39 nghìn', 'Phao rất nhạy', 'Xin chào!!'].sort());
    const item = (await http.get(`${C}/items/${r.itemId}`).set(as()).expect(200)).body;
    expect(item.tags.sort()).toEqual(['ai-voice', 'azure-namminh', 'dub']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.dub.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      model: 'azure-neural-tts',
      providerId: null,
      lines: 3,
    });
  });

  it('says why when Azure refuses the key or stays busy, and makes no item', async () => {
    const [before] = await db`SELECT count(*)::int AS n FROM content.items`;
    azure.status = 401;
    const denied = (await speak(ids.script, { voice: 'azure-hoaimy' }).expect(502)).body.error;
    expect(denied.code).toBe('VOICE_PROVIDER_ERROR');
    expect(denied.message).toContain('Azure từ chối key');
    azure.status = 200;
    azure.requests.length = 0;
    azure.busy = 99;
    const busy = (await speak(ids.script, { voice: 'azure-hoaimy' }).expect(502)).body.error;
    expect(busy.message).toContain('gói miễn phí F0');
    // The first try and four more.
    expect(azure.requests).toHaveLength(5);
    azure.busy = 0;
    const [after] = await db`SELECT count(*)::int AS n FROM content.items`;
    expect(after!.n).toBe(before!.n);
  });
});
