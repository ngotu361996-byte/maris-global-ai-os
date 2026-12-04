import type { INestApplication } from '@nestjs/common';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { COVER_REVIEW_LIMITS, parseCoverReview } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 98 (Media AI): an AI that looks at pictures reviews the areas the text search found in a
 * video. The browser sends one sheet with a frame for each area, the area outlined and numbered;
 * the AI says for each whether it is old text laid over the video (cover it) or text of the
 * scene, such as a label on a product (keep it). Nothing is kept but the call and audit records.
 */
const OWNER = {
  email: 'owner98@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Xem vùng che',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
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
const SUB = { x: 10, y: 80, w: 80, h: 6, at: 3.5, text: 'Chu y nhin, chiec phao nay' };
const LABEL = { x: 40, y: 40, w: 20, h: 5, at: 1 };

describe('Sprint 98: reading the verdicts', () => {
  it('takes one verdict for each area and covers an area the AI says nothing about', () => {
    expect(
      parseCoverReview(
        'Đây: {"areas": [{"area": 2, "cover": false, "reason": "  Chữ in   trên phao "}, {"area": 9, "cover": false}]}',
        3,
      ),
    ).toEqual([
      { cover: true, reason: 'AI không nói gì về vùng này, nên vẫn che' },
      { cover: false, reason: 'Chữ in trên phao' },
      { cover: true, reason: 'AI không nói gì về vùng này, nên vẫn che' },
    ]);
    expect(() => parseCoverReview('không', 1)).toThrow('JSON');
    expect(() => parseCoverReview('{"x": 1}', 1)).toThrow('danh sách vùng');
  });
});

describe('Sprint 98 (e2e): an AI says which areas of a video to cover', () => {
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
  const ids = { video: '', photo: '' };
  const SHEET = jpeg(1024, 512, 'sheet');
  const review = (id: string, areas: unknown = [SUB, LABEL], sheet = SHEET) =>
    upload(
      `${C}/assets/${id}/review-covers?areas=${encodeURIComponent(typeof areas === 'string' ? areas : JSON.stringify(areas))}`,
      'vung-che.jpg',
      sheet,
    );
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-98' })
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
        `${C}/assets/upload?rightsStatus=owned&title=Video phao`,
        'phao.mp4',
        MP4,
      ).expect(201)
    ).body.id;
    ids.photo = (
      await upload(
        `${C}/assets/upload?rightsStatus=owned&title=Ảnh`,
        'anh.png',
        Buffer.from(PNG_HEX, 'hex'),
      ).expect(201)
    ).body.id;
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('needs a video, a real sheet and the areas shown on it', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    expect(await code(review(ids.photo))).toBe('COVER_REVIEW_NOT_VIDEO');
    for (const areas of ['', 'không', '[]', JSON.stringify([{ ...SUB, extra: 1 }])])
      expect(await code(review(ids.video, areas))).toBe('VALIDATION_FAILED');
    const many = Array.from({ length: COVER_REVIEW_LIMITS.areasMax + 1 }, () => SUB);
    expect(await code(review(ids.video, many))).toBe('VALIDATION_FAILED');
    expect(await code(review(ids.video, [SUB], jpeg(32, 32)))).toBe('VISUAL_FRAMES_INVALID');
    expect(await code(review(ids.video, [SUB], Buffer.from(PNG_HEX, 'hex')))).toBe(
      'VISUAL_FRAMES_INVALID',
    );
    await http
      .post(
        `${C}/assets/${ids.video}/review-covers?areas=${encodeURIComponent(JSON.stringify([SUB]))}`,
      )
      .set('Content-Type', 'application/octet-stream')
      .send(SHEET)
      .expect(401);
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(review(ids.video), 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(chats()).toHaveLength(0);
  });

  it('shows the AI the sheet and the areas, and returns a verdict for each', async () => {
    fake.reply = () =>
      JSON.stringify({
        areas: [
          { area: 1, cover: true, reason: 'Phụ đề tiếng Trung chèn đè ở cuối khung hình.' },
          { area: 2, cover: false, reason: 'Chữ in trên thân phao, thuộc sản phẩm.' },
        ],
      });
    const r = (await review(ids.video).expect(200)).body;
    expect(r).toEqual({
      areas: [
        { cover: true, reason: 'Phụ đề tiếng Trung chèn đè ở cuối khung hình.' },
        { cover: false, reason: 'Chữ in trên thân phao, thuộc sản phẩm.' },
      ],
      model: 'A-model',
    });
    const [system, user] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('KHÔNG CẦN CHE');
    expect(system.content).toContain('chữ in trên sản phẩm');
    expect(user.content[0].text).toContain(
      'Vùng 1: phía dưới khung hình, rộng 80%, cao 6%, ở giây 3.5',
    );
    expect(user.content[0].text).toContain('“Chu y nhin, chiec phao nay”');
    expect(user.content[0].text).toContain('Vùng 2: ở giữa khung hình');
    expect(user.content[1].image_url.url).toBe(
      `data:image/jpeg;base64,${SHEET.toString('base64')}`,
    );

    const [audit] = await db`
      SELECT metadata, target_id FROM security.audit_logs
      WHERE action = 'content.asset.covers_reviewed' AND tenant_id = ${tenantId}`;
    expect(audit!.target_id).toBe(ids.video);
    expect(audit!.metadata).toMatchObject({
      areas: 2,
      cover: [true, false],
      framesFrom: 'browser',
      sheetSha256: createHash('sha256').update(SHEET).digest('hex'),
      model: 'A-model',
    });
    const [call] = await db`
      SELECT model, outcome, content_item_id FROM ai.provider_calls WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC, id DESC LIMIT 1`;
    expect(call).toMatchObject({ model: 'A-model', outcome: 'ok', content_item_id: null });
  });

  it('says so when the answer cannot be used, and records the call', async () => {
    fake.reply = () => 'Tôi không xem được ảnh.';
    expect((await review(ids.video).expect(502)).body.error.code).toBe('COVER_REVIEW_UNREADABLE');
    const [n] =
      await db`SELECT count(*)::int AS n FROM ai.provider_calls WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(2);
  });
});
