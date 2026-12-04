import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CAPTION_LIMITS, parseYoutubeDraft } from '@maris/contracts';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 101 (Content Factory): the AI caption writer of Sprint 100 also writes for TikTok and for
 * YouTube, where it gives a title, a description and tags that fit YouTube's rules.
 */
const OWNER = {
  email: 'owner101@example.com',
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

describe('Sprint 101: a YouTube answer made to fit YouTube', () => {
  it('splits the title, description and tags and keeps them in the limits', () => {
    const r = parseYoutubeDraft(
      [
        '```',
        `**TIÊU ĐỀ:** Máy câu Golf DC tiếng kêu đã tai #maycau ${'x'.repeat(120)}`,
        '**MÔ TẢ:**',
        'Đoạn một.',
        '',
        '',
        '',
        'Đoạn hai. #maycau',
        'THẺ: #máy câu, golf dc, Golf DC, , câu cá',
        '```',
      ].join('\n'),
    );
    expect(r.title.startsWith('Máy câu Golf DC tiếng kêu đã tai x')).toBe(true);
    expect(r.title).not.toContain('#');
    expect([...r.title]).toHaveLength(CAPTION_LIMITS.youtubeTitleChars);
    expect(r.description).toBe('Đoạn một.\n\nĐoạn hai. #maycau');
    expect(r.tags).toEqual(['máy câu', 'golf dc', 'câu cá']);
  });

  it('cuts the description by bytes and the tags by total length, and takes plain text as the description', () => {
    const long = parseYoutubeDraft(
      `TIÊU ĐỀ: A\nMÔ TẢ:\n${'ệ'.repeat(3000)}\nTHẺ: ${Array.from({ length: 80 }, (_, i) => `the${i}`).join(', ')}`,
    );
    expect(new TextEncoder().encode(long.description).length).toBeLessThanOrEqual(
      CAPTION_LIMITS.youtubeDescriptionBytes,
    );
    expect(long.description.length).toBe(Math.floor(CAPTION_LIMITS.youtubeDescriptionBytes / 3));
    expect(long.tags.join('').length).toBeLessThanOrEqual(CAPTION_LIMITS.youtubeTagsChars);
    expect(long.tags.length).toBeLessThanOrEqual(CAPTION_LIMITS.youtubeTagsMax);
    expect(parseYoutubeDraft('Chỉ có mô tả')).toEqual({
      title: '',
      description: 'Chỉ có mô tả',
      tags: [],
    });
  });
});

describe('Sprint 101 (e2e): the AI writes for TikTok and YouTube', () => {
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-101' })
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

  it('refuses an unknown place to post to', async () => {
    const r = await draft({ platform: 'zalo' }).expect(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    expect(chats()).toHaveLength(0);
  });

  it('writes a short TikTok caption under the TikTok rules', async () => {
    fake.reply = () => 'Nghe tiếng kêu là mê! 🎣 Bấm giỏ hàng nhé #maycau #golfdc';
    const r = (await draft({ platform: 'tiktok' }).expect(200)).body;
    expect(r.caption).toBe('Nghe tiếng kêu là mê! 🎣 Bấm giỏ hàng nhé #maycau #golfdc');
    expect(r.title).toBeUndefined();
    expect(r.tags).toBeUndefined();
    const [system, user] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('trên TikTok');
    expect(user.content).toContain('TÊN THÀNH PHẨM: Giới thiệu Máy Câu');
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.caption_drafted' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ platform: 'tiktok', products: [ids.product] });
  });

  it('writes a YouTube title, description and tags, and warns about numbers in the title', async () => {
    fake.reply = () =>
      [
        'TIÊU ĐỀ: Golf DC giảm 30% | Máy câu tiếng kêu đã tai',
        'MÔ TẢ:',
        'Máy câu Golf DC, thắng 10 hạt nam châm, giá 1.290.000đ.',
        'Đăng ký kênh để xem thêm! #maycau',
        'THẺ: máy câu, golf dc, câu cá',
      ].join('\n');
    const r = (await draft({ platform: 'youtube' }).expect(200)).body;
    expect(r.title).toBe('Golf DC giảm 30% | Máy câu tiếng kêu đã tai');
    expect(r.caption).toBe(
      'Máy câu Golf DC, thắng 10 hạt nam châm, giá 1.290.000đ.\nĐăng ký kênh để xem thêm! #maycau',
    );
    expect(r.tags).toEqual(['máy câu', 'golf dc', 'câu cá']);
    expect(r.warnings).toEqual(['Số liệu không có trong thông tin sản phẩm hoặc yêu cầu: 30']);
    const [system] = chats().at(-1)!.body.messages;
    expect(system.content).toContain('trên YouTube');
    expect(system.content).toContain('THẺ: <thẻ 1>');
  });

  it('says so when the YouTube answer has no description', async () => {
    fake.reply = () => 'TIÊU ĐỀ: Chỉ có tiêu đề\nMÔ TẢ:\nTHẺ: a';
    expect((await draft({ platform: 'youtube' }).expect(502)).body.error.code).toBe(
      'CAPTION_AI_FAILED',
    );
  });
});
