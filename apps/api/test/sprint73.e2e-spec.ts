import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 73 (Media AI, Sprint D): a cloud AI translates the text in an image of the library (skill
 * img.translate_text). The words sent to the AI are written by the system, so it is told to change
 * the text and nothing else; the result is a draft item in the target language.
 */
const OWNER = {
  email: 'owner73@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Dịch Ảnh',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);

describe('Sprint 73 (e2e): a cloud AI translates the text in an image', () => {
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
  const ids = { photo: '', banned: '', text: '', item: '' };
  const edit = (id: string, body: object) =>
    http.post(`${C}/assets/${id}/ai-edit`).set(as()).send(body);
  const calls = () =>
    db`SELECT model, outcome, error_code, cost_usd, input_tokens, output_tokens
       FROM ai.provider_calls WHERE tenant_id = ${tenantId} ORDER BY created_at, id`;
  const provider = (name: string, baseUrl: string, secretRef: string) =>
    http
      .post('/api/v1/ai/providers')
      .set(as())
      .send({ name, kind: 'openai', baseUrl, secretRef, defaultModel: 'A-model' })
      .expect(201);
  let secretRef = '';

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    secretRef = (
      await http
        .post('/api/v1/secrets')
        .set(as())
        .send({ name: 'fake.api_key', value: 'sk-fake-key-73' })
        .expect(201)
    ).body.reference;
    const up = async (query: string, name: string, tag: string) =>
      (await upload(`${C}/assets/upload?${query}`, name, png(tag)).expect(201)).body.id as string;
    ids.photo = await up('rightsStatus=owned&title=Áo thun trắng', 'ao.png', 'a');
    ids.banned = await up('rightsStatus=restricted&title=Ảnh cấm dùng', 'cam.png', 'b');
    ids.text = (
      await http
        .post(`${C}/assets`)
        .set(as())
        .send({ title: 'Ghi chú', kind: 'text', body: 'Nội dung' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await db.end();
  });

  const translate = (id: string, body: object) =>
    http.post(`${C}/assets/${id}/ai-translate`).set(as()).send(body);

  it('needs a provider, a usable image and a known language', async () => {
    const code = async (id: string, body: object, status = 400) =>
      (await translate(id, body).expect(status)).body.error.code;
    expect(await code(ids.photo, { language: 'en' })).toBe('IMAGE_EDIT_NO_PROVIDER');
    await provider('A', `${fake.baseUrl}/a`, secretRef);
    await translate(ids.photo, {}).expect(400);
    await translate(ids.photo, { language: 'xx' }).expect(400);
    await translate(ids.photo, { language: 'en', prompt: 'Vẽ thêm chữ' }).expect(400);
    await translate(ids.photo, { language: 'en', keep: 'a'.repeat(301) }).expect(400);
    expect(await code(ids.banned, { language: 'en' })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code(ids.text, { language: 'en' })).toBe('MEDIA_NOT_IMAGE');
    await http.post(`${C}/assets/${ids.photo}/ai-translate`).send({ language: 'en' }).expect(401);
    expect(fake.requests.filter((r) => r.path.endsWith('/images/edits'))).toHaveLength(0);
    expect(await calls()).toHaveLength(0);
  });

  it('tells the AI to change the text only, and keeps the result in the target language', async () => {
    const r = (await translate(ids.photo, { language: 'en', keep: 'MARIS, X5 Pro' }).expect(201))
      .body;
    ids.item = r.itemId;
    expect(r).toMatchObject({
      title: 'Áo thun trắng · Tiếng Anh',
      language: 'en',
      model: 'gpt-image-2.6-sunburst',
      quality: 'medium',
      costUsd: 0.1285,
    });
    const sent = fake.requests.at(-1)!;
    expect(sent.path).toBe('/a/images/edits');
    expect(sent.body).toMatchObject({
      model: 'gpt-image-2.6-sunburst',
      quality: 'medium',
      size: 'auto',
    });
    expect(sent.body.prompt).toContain('Translate every piece of text in this image into English.');
    expect(sent.body.prompt).toContain(
      'Keep numbers, prices, units and measurements exactly as they are.',
    );
    expect(sent.body.prompt).toContain('Do not change anything else');
    expect(sent.body.prompt).toContain(
      'Leave these words untranslated, exactly as written: MARIS, X5 Pro',
    );
    expect(sent.body.images).toHaveLength(1);

    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'image', status: 'draft', language: 'en' });
    expect(item.tags.sort()).toEqual(['ai-image', 'ai-translated']);
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${ids.item}`;
    expect(version!.source_asset_ids).toEqual([ids.photo]);
    expect(version!.note).toContain('dịch sang Tiếng Anh');
    expect(version!.note).toContain('Giữ nguyên: MARIS, X5 Pro');
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.image_translate.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      assetId: ids.photo,
      language: 'en',
      keep: 'MARIS, X5 Pro',
      costUsd: 0.1285,
    });
    expect(await calls()).toEqual([
      expect.objectContaining({
        model: 'gpt-image-2.6-sunburst',
        outcome: 'ok',
        cost_usd: '0.128500',
      }),
    ]);
  });

  it('names Vietnamese with its accents, and takes the chosen model, size and title', async () => {
    const r = (
      await translate(ids.photo, {
        language: 'vi',
        model: 'gpt-image-2.6-flare',
        quality: 'high',
        size: '1024x1536',
        title: 'Áo thun, bản tiếng Việt',
      }).expect(201)
    ).body;
    expect(r).toMatchObject({ title: 'Áo thun, bản tiếng Việt', language: 'vi' });
    const sent = fake.requests.at(-1)!.body;
    expect(sent).toMatchObject({
      model: 'gpt-image-2.6-flare',
      quality: 'high',
      size: '1024x1536',
    });
    expect(sent.prompt).toContain('into Vietnamese (with all diacritics).');
    expect(sent.prompt).not.toContain('Leave these words');
  });

  it('records a failed call and makes no item when the provider refuses', async () => {
    fake.modes.a = '400';
    const r = (await translate(ids.photo, { language: 'th' }).expect(502)).body;
    expect(r.error.code).toBe('IMAGE_EDIT_PROVIDER_ERROR');
    fake.modes.a = 'ok';
    const rows = await calls();
    expect(rows.at(-1)).toMatchObject({ outcome: 'error', error_code: 'UPSTREAM' });
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(2);
  });
});
