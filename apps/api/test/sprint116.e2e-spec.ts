import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 116 (Media AI): an AI checks a video assembled from other videos on its own. There is no
 * source image to compare with, so it gets only the sheet of frames, with the new lines and the
 * logo the assembly put on, and looks for old text left showing, bad covers and unreadable lines.
 * What it finds shows as warnings like any visual check.
 */
const OWNER = {
  email: 'owner116@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Tự Kiểm',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);
const mp4 = (tag: string) =>
  Buffer.concat([
    Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
    Buffer.from('00000008667265650000000c6d646174deadbeef', 'hex'),
    Buffer.from(tag),
  ]);
const jpeg = (w: number, h: number, tag = '') => {
  const sof = Buffer.from('ffc0001108000000000301220002110103110100', 'hex').subarray(0, 19);
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  return Buffer.concat([
    Buffer.from('ffd8', 'hex'),
    sof,
    Buffer.from(tag),
    Buffer.from('ffd9', 'hex'),
  ]);
};

describe('Sprint 116 (e2e): an AI checks an assembled video on its own', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  let userId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const ids = { clip: '', logo: '', made: '', plain: '' };
  const SHEET = jpeg(1536, 2048, 'sheet');
  const check = (id: string, times = '1,5,9,13') =>
    upload(`${C}/items/${id}/visual-check-video?times=${times}`, 'khung-hinh.jpg', SHEET);
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body;
    tenantId = me.memberships[0].tenantId;
    userId = me.id ?? me.userId;
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-116' })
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
    ids.clip = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=Máy câu`,
        'may-cau.mp4',
        mp4('c'),
      ).expect(201)
    ).body.id;
    ids.logo = (
      await upload(`${C}/assets/upload?rightsStatus=owned&title=Logo`, 'logo.png', png('l')).expect(
        201,
      )
    ).body.id;
    const item = async (title: string) =>
      (await http.post(`${C}/items`).set(as()).send({ title, kind: 'video' }).expect(201)).body
        .id as string;
    // One made by an assembly job (the job row stands for the one the worker ran) ...
    ids.made = await item('Video dựng máy câu');
    await upload(
      `${C}/items/${ids.made}/versions/upload?sourceAssetIds=${ids.clip},${ids.logo}&note=${encodeURIComponent('Video dựng từ 2 đoạn, có che chữ cũ, có logo')}`,
      'dung.mp4',
      mp4('d'),
    ).expect(201);
    const job = randomUUID();
    await db`
      INSERT INTO infra.worker_jobs (id, tenant_id, kind, title, input, status, created_by)
      VALUES (${job}, ${tenantId}, 'media.assemble', 'Dựng video', ${db.json({
        clips: [
          { assetId: ids.clip, caption: 'Máy câu   mới, quay êm' },
          { assetId: ids.clip, caption: 'Giá tốt, giao nhanh' },
          { assetId: ids.clip, caption: 'Máy câu mới, quay êm' },
        ],
        logoAssetId: ids.logo,
        logo: { position: 'top-right', sizePct: 25, opacity: 100 },
      })}, 'completed', ${userId})`;
    await db`
      UPDATE content.item_versions SET worker_job_id = ${job} WHERE item_id = ${ids.made}`;
    // ... and one whose video was uploaded by hand, with a video as its source.
    ids.plain = await item('Video tự làm');
    await upload(
      `${C}/items/${ids.plain}/versions/upload?sourceAssetIds=${ids.clip}`,
      'tu-lam.mp4',
      mp4('p'),
    ).expect(201);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('shows the AI only the frames, with the new lines and logo, and keeps what it finds', async () => {
    fake.reply = () =>
      JSON.stringify({
        verdict: 'changed',
        findings: [
          { kind: 'text', note: 'Khung 2 (giây 5): còn chữ Trung Quốc ở mép dưới dải che.' },
          { kind: 'caption', note: 'Khung 4 (giây 13): lời mới bị cắt ở mép phải.' },
        ],
        summary: 'Còn sót chữ cũ ở giây 5.',
      });
    const r = (await check(ids.made).expect(201)).body;
    const [system, user] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('dựng lại từ video có sẵn');
    expect(system.content).toContain('chữ cũ còn sót');
    const text = user.content[0].text as string;
    // Each line once, its spaces tidied; the logo where it was put.
    expect(text).toContain(
      'Lời mới in trên video (đúng, không phải chữ cũ): “Máy câu mới, quay êm” / “Giá tốt, giao nhanh”',
    );
    expect(text).toContain('Logo mới của chủ video: góc trên phải, rộng khoảng 25% khung.');
    expect(text).toContain('khung 4 ở giây 13');
    expect(text).toContain('Ghi chú về video: Video dựng từ 2 đoạn');
    // No source image: only the sheet.
    expect(user.content).toHaveLength(2);
    expect(user.content[1].image_url.url).toBe(
      `data:image/jpeg;base64,${SHEET.toString('base64')}`,
    );

    expect(r.visualCheck).toMatchObject({
      mode: 'assembled',
      sourceAssetId: ids.clip,
      verdict: 'changed',
    });
    const visual = r.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'));
    expect(visual.map((c: { code: string }) => c.code)).toEqual(['VISUAL_TEXT', 'VISUAL_CAPTION']);
    expect(visual[1].message).toBe(
      'AI tự kiểm tra video dựng – Lời mới: Khung 4 (giây 13): lời mới bị cắt ở mép phải.',
    );
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.visual_checked' AND target_id = ${ids.made}`;
    expect(audit!.metadata).toMatchObject({
      mode: 'assembled',
      sourceAssetId: ids.clip,
      findings: ['text', 'caption'],
      frames: [1, 5, 9, 13],
    });
  });

  it('checks a hand-made video with a video source without claiming what lines it has', async () => {
    fake.reply = () => JSON.stringify({ verdict: 'same', findings: [], summary: 'Sạch.' });
    const r = (await check(ids.plain, '2').expect(201)).body;
    const text = chats().at(-1)!.body.messages[1].content[0].text as string;
    expect(text).toContain('Không rõ video có lời mới hay logo mới nào');
    expect(text).not.toContain('Lời mới in trên video');
    expect(text).not.toContain('Logo mới của chủ video');
    expect(r.visualCheck).toMatchObject({ mode: 'assembled', verdict: 'same', findings: [] });
  });
});
