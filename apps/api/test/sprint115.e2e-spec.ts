import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  STORYBOARD_HEARD_MAX,
  STORYBOARD_SCRIPT_RULES,
  storyboardScriptPrompt,
} from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 115 (Media AI, asked by the owner: AI does the whole video): before writing the script,
 * the AI has what is said in each video (its speech turned into text) and the text printed on it,
 * besides the summary of its scenes, and translates the facts it finds there.
 */
const OWNER = {
  email: 'owner115@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Nghe và đọc',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const beat = {
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities: ['diagnostics', 'media.find_text'],
};

describe('Sprint 115: the script is written from what is said and printed in the videos', () => {
  it('gives the AI the speech and the printed text of each video, cut to a size', () => {
    const p = storyboardScriptPrompt(
      [
        {
          title: '犀瓦力高尔夫DC水滴轮',
          summary: 'Máy câu ngang trên tay',
          heard: { language: 'zh', text: '只要百元出头的价位' },
          read: ['双刹车防炸线', '7.2速比 8KG刹车力'],
        },
        { title: 'Video B', summary: null, heard: null, read: [] },
        { title: 'Video C', summary: null, heard: { language: null, text: 'x'.repeat(2000) } },
      ],
      'bán máy câu',
      30,
      'vi',
    );
    expect(p).toContain('Lời nói trong video 1 (tiếng zh): 只要百元出头的价位');
    expect(p).toContain('Chữ in trên video 1: 双刹车防炸线 / 7.2速比 8KG刹车力');
    expect(p).not.toContain('Lời nói trong video 2');
    expect(p).not.toContain('Chữ in trên video 2');
    expect(p).toContain(`Lời nói trong video 3: ${'x'.repeat(STORYBOARD_HEARD_MAX)}\n`.trimEnd());
    expect(p).not.toContain('x'.repeat(STORYBOARD_HEARD_MAX + 1));
    // The AI translates what it finds there, and leaves out the source's own prices.
    expect(STORYBOARD_SCRIPT_RULES).toContain('dịch ý');
    expect(STORYBOARD_SCRIPT_RULES).toContain('Không nêu giá tiền hay khuyến mãi của video gốc');
  });
});

describe('Sprint 115 (e2e): what the AI had of each video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let key = '';
  const ids = { a: '', b: '' };
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = () => ({ 'X-Maris-Device': key });
  const C = '/api/v1/content';
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const video = async (title: string, tag: string) =>
    (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=${encodeURIComponent(title)}`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', `${tag}.mp4`)
        .send(mp4(tag))
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    ids.a = await video('Máy câu Golf DC', 'a');
    ids.b = await video('Máy câu chưa xem', 'b');
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'AI-01', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'AI-01' } })
        .expect(200)
    ).body.token;
    await http.post('/api/v1/agent/heartbeat').set(agent()).send(beat).expect(200);
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-115' })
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
    // What a worker heard in video A (and an older, failed attempt that is not used).
    const by = db`(SELECT created_by FROM content.assets WHERE id = ${ids.a})`;
    await db`
      INSERT INTO content.subtitles (id, tenant_id, asset_id, title, language, source, status, cues, created_by)
      VALUES (gen_random_uuid(), ${tenantId}, ${ids.a}, 'Lời nói', 'zh', 'speech', 'ready',
        ${db.json([
          { start: 0, end: 2, text: '只要百元出头' },
          { start: 2, end: 4, text: '  双刹车系统 ' },
        ])}, ${by})`;
    await db`
      INSERT INTO content.subtitles (id, tenant_id, asset_id, title, language, source, status, cues, created_by)
      VALUES (gen_random_uuid(), ${tenantId}, ${ids.a}, 'Bản dịch', 'vi', 'translation', 'ready',
        ${db.json([{ start: 0, end: 2, text: 'Bản dịch không dùng' }])}, ${by})`;
    // And what it read printed on it: one line read surely, one unsurely.
    const F = `${C}/assets/${ids.a}/find-text`;
    const search = (await http.post(F).set(as()).send({}).expect(202)).body;
    const job = (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent())
        .send({ capabilities: beat.capabilities })
        .expect(200)
    ).body.job;
    expect(job.id).toBe(search.id);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent())
      .send({
        status: 'completed',
        result: {
          frames: 20,
          areas: [
            { x: 10, y: 80, w: 80, h: 4, share: 0.5, text: '双刹车防炸线', sure: 0.97 },
            { x: 10, y: 80, w: 80, h: 4, share: 0.5, text: '双刹车防炸线', sure: 0.95 },
            { x: 10, y: 40, w: 50, h: 4, share: 0.2, text: '盒子上的字', sure: 0.6 },
          ],
        },
      })
      .expect(200);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('writes from the speech and the printed text, and says what it had of each video', async () => {
    fake.reply = () => JSON.stringify({ lines: ['Phanh kép chống rối dây.', 'Đặt ngay nhé!'] });
    const r = (
      await http
        .post(`${C}/assemble/storyboard/script`)
        .set(as())
        .send({ assetIds: [ids.a, ids.b], goal: 'bán máy câu', targetSec: 15 })
        .expect(200)
    ).body;
    expect(r.lines).toEqual(['Phanh kép chống rối dây.', 'Đặt ngay nhé!']);
    expect(r.looked).toEqual([
      { assetId: ids.a, described: false, heard: true, read: true },
      { assetId: ids.b, described: false, heard: false, read: false },
    ]);
    const asked = chats().at(-1)!.body.messages.at(-1).content as string;
    expect(asked).toContain('Lời nói trong video 1 (tiếng zh): 只要百元出头 双刹车系统');
    expect(asked).not.toContain('Bản dịch không dùng');
    // Each text once; what was read unsurely is not given as fact.
    expect(asked).toContain('Chữ in trên video 1: 双刹车防炸线\n');
    expect(asked).not.toContain('盒子上的字');
    expect(asked).not.toContain('Lời nói trong video 2');
    fake.reply = undefined;
  });
});
