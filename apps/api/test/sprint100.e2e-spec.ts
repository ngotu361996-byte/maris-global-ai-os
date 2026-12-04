import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CAPTION_LIMITS, tidyCaption } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 100 (Content Factory): an AI writes the caption for posting a video. It is given the
 * item's title and note, the titles of its sources, the Vietnamese subtitles of its source video
 * and verified product facts; the caption is only returned for the person to edit, and numbers
 * not in the facts are warned about.
 */
const OWNER = {
  email: 'owner100@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Viết chú thích',
};
const MP4 = Buffer.concat([
  Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
  Buffer.from('00000008667265650000000c6d646174deadbeef', 'hex'),
]);
const CAPTION = [
  'Máy câu Golf DC tiếng kêu cực đã tai! 🎣',
  'Thắng từ 10 hạt nam châm, quăng xa không rối dây. Giá chỉ 1.290.000đ.',
  'Inbox ngay để được tư vấn!',
  '#maycau #golfdc #cauca',
].join('\n');

describe('Sprint 100: the caption made ready for the box', () => {
  it('drops a code fence, quotes and hashtags past the limit', () => {
    const tags = Array.from({ length: CAPTION_LIMITS.hashtagsMax + 3 }, (_, i) => `#t${i}`).join(
      ' ',
    );
    const t = tidyCaption(`\`\`\`\n“Câu cá vui!\n\n\n\n${tags}”\n\`\`\``);
    expect(t.startsWith('Câu cá vui!\n\n#t0')).toBe(true);
    expect(t.match(/#t\d+/g)).toHaveLength(CAPTION_LIMITS.hashtagsMax);
    expect(tidyCaption('x'.repeat(CAPTION_LIMITS.maxChars + 50))).toHaveLength(
      CAPTION_LIMITS.maxChars,
    );
  });
});

describe('Sprint 100 (e2e): an AI writes the caption of a video', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { video: '', product: '', loose: '', item: '' };
  const upload = (path: string, name: string, data: Buffer) =>
    http
      .post(path)
      .set(as())
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .send(data);
  const draft = (body: object = {}, id = ids.item) =>
    http.post(`${C}/items/${id}/caption-draft`).set(as()).send(body);
  const chats = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions'));
  const product = async (name: string, verify: boolean) => {
    const id = (
      await http
        .post(`${C}/assets`)
        .set(as())
        .send({
          title: name,
          kind: 'product',
          product: {
            name,
            price: 1290000,
            currency: 'VND',
            specs: [{ key: 'Thắng', value: '10 hạt nam châm' }],
          },
          rightsStatus: 'owned',
        })
        .expect(201)
    ).body.id as string;
    if (verify) await http.post(`${C}/assets/${id}/verify`).set(as()).expect(200);
    return id;
  };

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body;
    tenantId = me.memberships[0].tenantId;
    const secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-100' })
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
        `${C}/assets/upload?rightsStatus=owned&title=${encodeURIComponent('久岩钻石系列 Golf DC 渔轮 #钓鱼')}`,
        'golf.mp4',
        MP4,
      ).expect(201)
    ).body.id;
    ids.product = await product('Máy câu Golf DC', true);
    ids.loose = await product('Máy câu chưa xác minh', false);
    // The Vietnamese subtitles of the video, as a worker and a translation would leave them.
    await db`
      INSERT INTO content.subtitles (id, tenant_id, asset_id, title, language, source, status, cues, created_by)
      VALUES (gen_random_uuid(), ${tenantId}, ${ids.video}, 'Phụ đề', 'vi', 'translation', 'ready',
        ${db.json([
          { start: 0, end: 2, text: 'Chính là mẫu Golf DC' },
          { start: 2, end: 4, text: 'với âm thanh hấp dẫn này' },
        ])},
        (SELECT created_by FROM content.assets WHERE id = ${ids.video}))`;
    ids.item = (
      await http
        .post(`${C}/items`)
        .set(as())
        .send({ title: 'Giới thiệu Máy Câu', kind: 'video' })
        .expect(201)
    ).body.id;
    await upload(
      `${C}/items/${ids.item}/versions/upload?sourceAssetIds=${ids.video},${ids.product}&note=${encodeURIComponent('Video dựng từ 1 đoạn, có phụ đề')}`,
      'dung.mp4',
      MP4,
    ).expect(201);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  it('refuses unverified facts, a long hint, and runs no AI under the Emergency Stop', async () => {
    const code = async (r: request.Test, status = 400) => (await r.expect(status)).body.error.code;
    expect(await code(draft({ productAssetIds: [ids.loose] }))).toBe('CONTENT_FACTS_UNVERIFIED');
    expect(await code(draft({ productAssetIds: [ids.video] }))).toBe('CONTENT_NOT_PRODUCT');
    expect(await code(draft({ hint: 'x'.repeat(CAPTION_LIMITS.hintMax + 1) }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(await code(draft({ extra: 1 }))).toBe('VALIDATION_FAILED');
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(draft(), 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(chats()).toHaveLength(0);
  });

  it('gives the AI what is known of the video and returns the caption with warnings', async () => {
    fake.reply = () => `\`\`\`\n${CAPTION}\n\`\`\``;
    const r = (await draft({ hint: 'Nhấn mạnh tiếng kêu, mời inbox' }).expect(200)).body;
    expect(r.caption).toBe(CAPTION);
    expect(r.model).toBe('A-model');
    // 1.290.000 is the verified price, 10 is in the facts: nothing to warn about.
    expect(r.warnings).toEqual([]);
    const [system, user] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('Viết MỘT chú thích tiếng Việt');
    expect(user.content).toContain('TÊN THÀNH PHẨM: Giới thiệu Máy Câu');
    expect(user.content).toContain('GHI CHÚ CỦA NGƯỜI LÀM: Video dựng từ 1 đoạn, có phụ đề');
    expect(user.content).toContain('NGUỒN (tên tệp gốc): 久岩钻石系列 Golf DC 渔轮 #钓鱼');
    expect(user.content).toContain(
      'PHỤ ĐỀ TIẾNG VIỆT CỦA VIDEO:\nChính là mẫu Golf DC với âm thanh hấp dẫn này',
    );
    expect(user.content).toContain('Sản phẩm 1: Máy câu Golf DC');
    expect(user.content).toContain('GỢI Ý CỦA NGƯỜI ĐĂNG: Nhấn mạnh tiếng kêu, mời inbox');

    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.caption_drafted' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      products: [ids.product],
      hint: true,
      warnings: 0,
      model: 'A-model',
    });
    const [call] = await db`
      SELECT model, outcome, content_item_id FROM ai.provider_calls WHERE tenant_id = ${tenantId}`;
    expect(call).toMatchObject({ model: 'A-model', outcome: 'ok', content_item_id: ids.item });
  });

  it('warns about a number that is not in the facts, and says so when the AI writes nothing', async () => {
    fake.reply = () => 'Giảm 30% hôm nay! #maycau';
    const r = (await draft().expect(200)).body;
    expect(r.warnings).toEqual(['Số liệu không có trong thông tin sản phẩm hoặc yêu cầu: 30']);
    fake.reply = () => '   ';
    expect((await draft().expect(502)).body.error.code).toBe('CAPTION_AI_FAILED');
  });
});
