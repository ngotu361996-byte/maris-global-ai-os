import type { INestApplication } from '@nestjs/common';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { VIDEO_CHECK_LIMITS } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 78 (Media AI, Sprint E): the AI that looks at pictures also compares a video item with
 * the image it was made from. The reviewer's browser takes a few frames of the video and sends
 * them as one sheet; the AI gets the source image and the sheet. What it finds is kept like the
 * findings of an image: warnings in the automatic quality checks.
 */
const OWNER = {
  email: 'owner78@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty So Video',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);
const MP4 = Buffer.concat([
  Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
  Buffer.from('00000008667265650000000c6d646174deadbeef', 'hex'),
]);
/** The start of a JPEG of the given size: enough for the API, which only reads the size. */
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

describe('Sprint 78 (e2e): an AI compares a video item with its source image', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const ids = { photo: '', video: '', bare: '', image: '' };
  const SHEET = jpeg(1536, 1024, 'sheet');
  const check = (id: string, times = '0.4,1.2,2', sheet = SHEET) =>
    upload(`${C}/items/${id}/visual-check-video?times=${times}`, 'khung-hinh.jpg', sheet);
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-78' })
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
    ids.photo = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=Phao bơi`,
        'phao.png',
        png('a'),
      ).expect(201)
    ).body.id;
    const item = async (title: string, kind: string) =>
      (await http.post(`${C}/items`).set(as()).send({ title, kind }).expect(201)).body.id as string;
    ids.video = await item('Video phao bơi', 'video');
    await upload(
      `${C}/items/${ids.video}/versions/upload?sourceAssetIds=${ids.photo}&note=${encodeURIComponent('Phao nổi nhẹ trên mặt nước')}`,
      'phao.mp4',
      MP4,
    ).expect(201);
    ids.bare = await item('Video tự tải', 'video');
    await upload(`${C}/items/${ids.bare}/versions/upload`, 'tu-tai.mp4', MP4).expect(201);
    ids.image = await item('Ảnh', 'image');
    await upload(
      `${C}/items/${ids.image}/versions/upload?sourceAssetIds=${ids.photo}`,
      'anh.png',
      png('i'),
    ).expect(201);
    // Several uploads: more than the 5 seconds a hook gets when the whole suite is running.
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs a video item with a source image, a real sheet of frames and their moments', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    expect(await code(check(ids.image))).toBe('VISUAL_NOT_VIDEO');
    expect(await code(check(ids.bare))).toBe('VISUAL_NO_SOURCE');
    // The image route does not take a video.
    expect(await code(http.post(`${C}/items/${ids.video}/visual-check`).set(as()).send({}))).toBe(
      'VISUAL_NOT_IMAGE',
    );
    for (const times of ['', 'abc', '2,1', '1,1', '-1', '1;2', '1.2345'])
      expect(await code(check(ids.video, times))).toBe('VALIDATION_FAILED');
    const many = Array.from({ length: VIDEO_CHECK_LIMITS.maxFrames + 1 }, (_, i) => i).join(',');
    expect(await code(check(ids.video, many))).toBe('VALIDATION_FAILED');
    // Not a JPEG, a JPEG too small to show anything, and an empty body.
    expect(await code(check(ids.video, '1', png('x')))).toBe('VISUAL_FRAMES_INVALID');
    expect(await code(check(ids.video, '1', jpeg(32, 32)))).toBe('VISUAL_FRAMES_INVALID');
    expect(await code(check(ids.video, '1', Buffer.alloc(0)))).toBe('VISUAL_FRAMES_INVALID');
    const big = jpeg(1536, 1024, 'x'.repeat(VIDEO_CHECK_LIMITS.maxSheetMb * 1024 * 1024));
    expect(await code(check(ids.video, '1', big))).toBe('VISUAL_FRAMES_INVALID');

    await http
      .post(`${C}/items/${ids.video}/visual-check-video?times=1`)
      .set('Content-Type', 'application/octet-stream')
      .send(SHEET)
      .expect(401);
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(check(ids.video), 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(chats()).toHaveLength(0);
    const before = (await http.get(`${C}/items/${ids.video}`).set(as()).expect(200)).body;
    expect(before.visualCheck).toBeNull();
  });

  it('shows the AI the source image and the sheet, and keeps what it finds as warnings', async () => {
    fake.reply = () =>
      JSON.stringify({
        verdict: 'changed',
        findings: [
          { kind: 'text', note: 'Khung 3 (giây 2): chữ “MARIS” trên phao thành “MAR1S”.' },
          { kind: 'artifact', note: 'Khung 2 (giây 1.2): phao có thêm một tay nắm.' },
        ],
        summary: 'Chữ trên phao bị đổi ở cuối video.',
      });
    const r = (await check(ids.video).expect(201)).body;
    const sent = chats().at(-1)!;
    const [system, user] = sent.body.messages;
    expect(system.content).toContain('BẢNG KHUNG HÌNH');
    expect(system.content).toContain('Video được phép có chuyển động');
    expect(system.content).toContain('ở khung số mấy');
    expect(user.content[0].text).toContain('Ghi chú của người làm về video: Phao nổi nhẹ');
    expect(user.content[0].text).toContain(
      'khung 1 ở giây 0.4, khung 2 ở giây 1.2, khung 3 ở giây 2',
    );
    // The source image first, then the sheet as the browser sent it.
    expect(user.content).toHaveLength(3);
    expect(user.content[1].image_url.url).toBe(
      `data:image/png;base64,${png('a').toString('base64')}`,
    );
    expect(user.content[2].image_url.url).toBe(
      `data:image/jpeg;base64,${SHEET.toString('base64')}`,
    );

    expect(r.kind).toBe('video');
    expect(r.visualCheck).toMatchObject({
      version: 1,
      sourceAssetId: ids.photo,
      verdict: 'changed',
      summary: 'Chữ trên phao bị đổi ở cuối video.',
    });
    expect(r.visualCheck.findings).toHaveLength(2);
    const visual = r.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'));
    expect(visual.map((c: { code: string; level: string }) => [c.code, c.level])).toEqual([
      ['VISUAL_TEXT', 'warning'],
      ['VISUAL_ARTIFACT', 'warning'],
    ]);

    // The record says the frames came from the browser, which moments, and which sheet.
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.visual_checked' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      version: 1,
      sourceAssetId: ids.photo,
      verdict: 'changed',
      findings: ['text', 'artifact'],
      frames: [0.4, 1.2, 2],
      framesFrom: 'browser',
      sheetSha256: createHash('sha256').update(SHEET).digest('hex'),
    });
    const [call] = await db`
      SELECT model, outcome FROM ai.provider_calls WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC, id DESC LIMIT 1`;
    expect(call).toMatchObject({ model: 'A-model', outcome: 'ok' });

    // Warnings do not stop the video being sent for review.
    await http.post(`${C}/items/${ids.video}/submit`).set(as()).send({}).expect(200);
  });

  it('replaces the findings when asked again, keeps them when the AI fails, and a new version starts clean', async () => {
    fake.reply = () => JSON.stringify({ verdict: 'same', findings: [], summary: 'Giữ đúng.' });
    const clean = (await check(ids.video, '0.5').expect(201)).body;
    expect(clean.visualCheck).toMatchObject({ verdict: 'same', findings: [] });
    expect(clean.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'))).toEqual(
      [],
    );
    const [n] = await db`SELECT count(*)::int AS n FROM content.visual_checks`;
    expect(n!.n).toBe(1);

    fake.reply = () => 'Tôi không xem được ảnh.';
    expect((await check(ids.video).expect(502)).body.error.code).toBe('VISUAL_AI_UNREADABLE');
    const kept = (await http.get(`${C}/items/${ids.video}`).set(as()).expect(200)).body;
    expect(kept.visualCheck).toMatchObject({ verdict: 'same' });

    await http
      .post(`${C}/items/${ids.video}/reject`)
      .set(as())
      .send({ note: 'Làm lại' })
      .expect(200);
    await upload(
      `${C}/items/${ids.video}/versions/upload?sourceAssetIds=${ids.photo}`,
      'ban-2.mp4',
      Buffer.concat([MP4, Buffer.from('v2')]),
    ).expect(201);
    const next = (await http.get(`${C}/items/${ids.video}`).set(as()).expect(200)).body;
    expect(next.currentVersion).toBe(2);
    expect(next.visualCheck).toBeNull();
  });
});
