import type { INestApplication } from '@nestjs/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import {
  AZURE_VOICE_STYLE_LABEL,
  azureSsml,
  azureStyleOf,
  dubSubtitleSchema,
  localizeSchema,
  VOICE_INFO,
  VOICE_STYLE_PRESETS,
  voiceoverSchema,
  voiceStyleProblem,
} from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 86 (Media AI): reading styles. The owner said a dubbed video "had no style": the two
 * Vietnamese voices of Sprint 80 cannot be told how to read. Azure's MAI-Voice voices for
 * Vietnamese have speaking styles, sent as SSML `mstts:express-as`; a voice of OpenAI takes the
 * style as words.
 */
const OWNER = {
  email: 'owner86@example.com',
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

describe('Sprint 86 (e2e): reading styles for voice-overs and dubbing', () => {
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
    await http
      .post('/api/v1/secrets')
      .set(as())
      .send({ name: 'azure.speech_key', value: 'azure-key-86' })
      .expect(201);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await azure.stop();
    await db.end();
  });

  it('writes a style into the request only for a voice that has it', () => {
    expect(azureSsml('vi-VN-Grant:MAI-Voice-2.1', 'Giá <39>', 1, 'narrator')).toBe(
      '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="vi-VN"><voice name="vi-VN-Grant:MAI-Voice-2.1"><mstts:express-as style="narrator">Giá &lt;39&gt;</mstts:express-as></voice></speak>',
    );
    expect(azureSsml('v', 'a', 1.25, 'audiobook')).toContain(
      '<mstts:express-as style="audiobook"><prosody rate="+25%">a</prosody></mstts:express-as>',
    );
    // Without a style the request is what it was before this sprint.
    expect(azureSsml('v', 'a')).not.toContain('mstts');

    expect(VOICE_INFO['azure-mai-grant']).toMatchObject({
      gender: 'male',
      azure: 'vi-VN-Grant:MAI-Voice-2.1',
      styles: ['narrator', 'educational', 'agent', 'customer_call_center', 'neutral'],
    });
    expect(VOICE_INFO['azure-mai-harper'].styles).toEqual(['audiobook', 'neutral']);
    for (const v of ['azure-mai-grant', 'azure-mai-harper'] as const)
      for (const st of VOICE_INFO[v].styles!) expect(AZURE_VOICE_STYLE_LABEL[st]).toBeTruthy();
    expect(azureStyleOf('azure-mai-grant', 'narrator')).toBe('narrator');
    expect(azureStyleOf('azure-mai-harper', 'narrator')).toBeNull();
    expect(azureStyleOf('azure-hoaimy', 'narrator')).toBeNull();
    expect(azureStyleOf('nova', 'narrator')).toBeNull();
    expect(azureStyleOf('azure-mai-grant', null)).toBeNull();

    expect(voiceStyleProblem('azure-mai-grant', 'narrator')).toBeNull();
    expect(voiceStyleProblem('azure-mai-grant', null)).toBeNull();
    expect(voiceStyleProblem('azure-mai-harper', 'narrator')).toContain('audiobook, neutral');
    expect(voiceStyleProblem('azure-mai-grant', 'Đọc sôi nổi')).toContain('narrator');
    // The older Azure voices, the OpenAI voices and "auto" take any words, as before.
    expect(voiceStyleProblem('azure-hoaimy', 'Đọc sôi nổi')).toBeNull();
    expect(voiceStyleProblem('nova', 'Đọc sôi nổi')).toBeNull();
    expect(voiceStyleProblem('auto', 'narrator')).toBeNull();
    for (const schema of [voiceoverSchema, dubSubtitleSchema]) {
      expect(schema.safeParse({ voice: 'azure-mai-grant', style: 'agent' }).success).toBe(true);
      expect(schema.safeParse({ voice: 'azure-mai-grant', style: 'audiobook' }).success).toBe(
        false,
      );
      expect(schema.safeParse({ voice: 'azure-mai-harper' }).success).toBe(true);
    }
    expect(localizeSchema.safeParse({ language: 'vi', voice: 'azure-mai-grant' }).success).toBe(
      true,
    );
    expect(localizeSchema.safeParse({ language: 'en', voice: 'azure-mai-grant' }).success).toBe(
      false,
    );
    // Each ready-made style says it is Vietnamese and fits the 300 letters a style may have.
    expect(VOICE_STYLE_PRESETS.map((p) => p.key)).toEqual(['sales', 'review', 'story', 'expert']);
    for (const p of VOICE_STYLE_PRESETS) {
      expect(p.text).toContain('tiếng Việt');
      expect(p.text.length).toBeLessThanOrEqual(300);
    }
  });

  it('reads a text with a MAI-Voice voice in the chosen style', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    await speak(ids.script, { voice: 'azure-mai-harper', style: 'narrator' }).expect(400);
    await speak(ids.script, { voice: 'azure-mai-grant', style: 'Đọc thật sôi nổi' }).expect(400);
    expect(await code(speak(ids.english, { voice: 'azure-mai-grant' }))).toBe('VOICE_LANGUAGE');
    expect(azure.requests).toHaveLength(0);

    const r = (
      await speak(ids.script, { voice: 'azure-mai-grant', style: 'narrator', speed: 1.15 }).expect(
        201,
      )
    ).body;
    expect(r).toMatchObject({ voice: 'azure-mai-grant', chars: TEXT.length });
    expect(azure.requests).toHaveLength(1);
    const sent = azure.requests[0]!;
    expect(sent.headers['ocp-apim-subscription-key']).toBe('azure-key-86');
    expect(sent.body).toBe(azureSsml('vi-VN-Grant:MAI-Voice-2.1', TEXT, 1.15, 'narrator'));
    expect(sent.body).toContain('<mstts:express-as style="narrator">');

    const item = (await http.get(`${C}/items/${r.itemId}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'audio', status: 'draft', language: 'vi' });
    expect(item.tags.sort()).toEqual(['ai-voice', 'azure-mai-grant']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.voiceover.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      model: 'azure-mai-voice-2.1',
      voice: 'azure-mai-grant',
      providerId: null,
    });

    // No style: the voice reads in its own way, and nothing about styles is sent.
    azure.requests.length = 0;
    await speak(ids.script, { voice: 'azure-mai-harper' }).expect(201);
    expect(azure.requests[0]!.body).toBe(azureSsml('vi-VN-Harper:MAI-Voice-2.1', TEXT));
    // An older Azure voice is given words it cannot use: they are left out, as before.
    azure.requests.length = 0;
    await speak(ids.script, { voice: 'azure-hoaimy', style: 'Đọc thật sôi nổi' }).expect(201);
    expect(azure.requests[0]!.body).toBe(azureSsml('vi-VN-HoaiMyNeural', TEXT));
  });

  it('dubs a subtitle with a MAI-Voice voice, every line in the style', async () => {
    azure.requests.length = 0;
    await dub(ids.sub, { voice: 'azure-mai-harper', style: 'agent' }).expect(400);
    await dub(ids.zhSub, { voice: 'azure-mai-harper' }).expect(400);
    expect(azure.requests).toHaveLength(0);
    const r = (await dub(ids.sub, { voice: 'azure-mai-harper', style: 'audiobook' }).expect(201))
      .body;
    expect(r).toMatchObject({ voice: 'azure-mai-harper', lines: 3 });
    expect(azure.requests).toHaveLength(3);
    for (const s of azure.requests) {
      expect(s.headers['x-microsoft-outputformat']).toBe('raw-24khz-16bit-mono-pcm');
      expect(s.body).toContain('<voice name="vi-VN-Harper:MAI-Voice-2.1">');
      expect(s.body).toContain('<mstts:express-as style="audiobook">');
    }
    expect(azure.requests.map((s) => s.body.replace(/<[^>]+>/g, '')).sort()).toEqual(
      ['Giá 39 nghìn', 'Phao rất nhạy', 'Xin chào!!'].sort(),
    );
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action LIKE 'content.%' AND metadata->>'voice' = 'azure-mai-harper'
        AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ model: 'azure-mai-voice-2.1' });
  });
});
