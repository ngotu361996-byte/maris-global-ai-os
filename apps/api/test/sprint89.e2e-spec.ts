import type { INestApplication } from '@nestjs/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { azureSsml, localizeSchema } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 89 (Media AI): the one-run localization can be told which voice reads and how. The run
 * keeps the style (migration 0050) until the subtitle is ready, then dubs with it.
 */
const OWNER = {
  email: 'owner89@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Bản Việt',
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

describe('Sprint 89 (e2e): voice and style of a one-run localization', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const azure = new FakeAzure();
  let token = '';
  let tenantId = '';
  let video = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const L = () => `${C}/assets/${video}/localize`;
  const srt = (cues: [string, string, string][]) =>
    cues.map(([a, b, text], i) => `${i + 1}\n${a} --> ${b}\n${text}\n`).join('\n');
  /** The latest run, once it has stopped moving. */
  const settled = async () => {
    for (let i = 0; i < 50; i++) {
      const run = (await http.get(L()).set(as()).expect(200)).body.localization;
      if (run.status === 'ready' || run.status === 'failed') return run;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the run did not end');
  };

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
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Review phao`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', 'r.mp4')
        .send(mp4('a'))
        .expect(201)
    ).body.id;
    // The speech is already a Vietnamese subtitle: a Vietnamese run goes straight to the voice.
    await http
      .post(`${C}/assets/${video}/subtitles`)
      .set(as())
      .send({
        mode: 'import',
        language: 'vi',
        file: srt([
          ['00:00:01,000', '00:00:02,500', 'Xin chào'],
          ['00:00:03,000', '00:00:05,000', 'Phao rất nhạy'],
        ]),
      })
      .expect(201);
    await http
      .post('/api/v1/secrets')
      .set(as())
      .send({ name: 'azure.speech_key', value: 'azure-key-89' })
      .expect(201);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await azure.stop();
    await db.end();
  });

  it('takes a style that fits the voice, and none by default', () => {
    expect(localizeSchema.parse({})).toMatchObject({ voice: 'auto', style: null, dub: true });
    const ok = (v: object) => localizeSchema.safeParse(v).success;
    expect(ok({ voice: 'azure-mai-grant', style: 'narrator' })).toBe(true);
    expect(ok({ voice: 'azure-mai-grant', style: 'audiobook' })).toBe(false);
    expect(ok({ voice: 'azure-mai-harper', style: 'Đọc thật sôi nổi' })).toBe(false);
    // An OpenAI voice and "auto" take words; without dubbing the style is not looked at.
    expect(ok({ voice: 'nova', style: 'Đọc thật sôi nổi' })).toBe(true);
    expect(ok({ style: 'Đọc thật sôi nổi' })).toBe(true);
    expect(ok({ voice: 'azure-mai-grant', style: 'audiobook', dub: false })).toBe(true);
    expect(ok({ voice: 'nova', style: 'a'.repeat(301) })).toBe(false);
    // The Azure voices still read Vietnamese only.
    expect(ok({ language: 'en', voice: 'azure-mai-grant', style: 'narrator' })).toBe(false);
  });

  it('refuses a style the voice does not have before anything is started', async () => {
    const r = await http
      .post(L())
      .set(as())
      .send({ language: 'vi', voice: 'azure-mai-harper', style: 'narrator' })
      .expect(400);
    expect(JSON.stringify(r.body)).toContain('audiobook');
    const [n] = await db`SELECT count(*)::int AS n FROM content.localizations`;
    expect(n!.n).toBe(0);
    expect(azure.requests).toHaveLength(0);
  });

  it('dubs the run with the chosen voice, every line in the chosen style', async () => {
    const started = (
      await http
        .post(L())
        .set(as())
        .send({ language: 'vi', voice: 'azure-mai-grant', style: 'narrator' })
        .expect(201)
    ).body;
    expect(started).toMatchObject({ voice: 'azure-mai-grant', style: 'narrator', dub: true });
    const run = await settled();
    expect(run).toMatchObject({ status: 'ready', voice: 'azure-mai-grant', style: 'narrator' });
    expect(run.voiceItemId).toBeTruthy();
    expect(azure.requests).toHaveLength(2);
    expect(azure.requests.map((s) => s.body).sort()).toEqual(
      ['Xin chào', 'Phao rất nhạy']
        .map((t) => azureSsml('vi-VN-Grant:MAI-Voice-2.1', t, 1, 'narrator'))
        .sort(),
    );
    const [row] = await db`SELECT voice, style FROM content.localizations WHERE id = ${run.id}`;
    expect(row).toMatchObject({ voice: 'azure-mai-grant', style: 'narrator' });
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.localization.started' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ voice: 'azure-mai-grant', style: 'narrator' });
  });

  it("reads in the voice's own way when no style is given, and keeps none without dubbing", async () => {
    azure.requests.length = 0;
    await http.post(L()).set(as()).send({ language: 'vi', voice: 'azure-mai-harper' }).expect(201);
    const run = await settled();
    expect(run).toMatchObject({ status: 'ready', voice: 'azure-mai-harper', style: null });
    expect(azure.requests).toHaveLength(2);
    for (const s of azure.requests) expect(s.body).not.toContain('mstts:express-as');

    azure.requests.length = 0;
    const quiet = (
      await http
        .post(L())
        .set(as())
        .send({ language: 'vi', dub: false, voice: 'azure-mai-grant', style: 'audiobook' })
        .expect(201)
    ).body;
    expect(quiet).toMatchObject({ dub: false, style: null });
    expect((await settled()).voiceItemId).toBeNull();
    expect(azure.requests).toHaveLength(0);
  });
});
