import type { INestApplication } from '@nestjs/common';
import { inflateSync } from 'node:zlib';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 74 (Media AI, Sprint D): a cloud AI erases what is inside the rectangles a person marked
 * on an image (skill img.erase_object). A mask of the image's size, transparent inside the
 * rectangles, goes with the image, so the AI is told to draw only there.
 */
const OWNER = {
  email: 'owner74@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Xóa Vật',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);

describe('Sprint 74 (e2e): a cloud AI erases what is inside marked rectangles', () => {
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-74' })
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

  const erase = (id: string, body: object) =>
    http.post(`${C}/assets/${id}/ai-erase`).set(as()).send(body);
  const box = { x: 0.5, y: 0.25, w: 0.25, h: 0.5 };

  it('needs a provider, a usable image and rectangles that make sense', async () => {
    const code = async (id: string, body: object, status = 400) =>
      (await erase(id, body).expect(status)).body.error.code;
    expect(await code(ids.photo, { regions: [box] })).toBe('IMAGE_EDIT_NO_PROVIDER');
    await provider('A', `${fake.baseUrl}/a`, secretRef);
    await erase(ids.photo, {}).expect(400);
    await erase(ids.photo, { regions: [] }).expect(400);
    await erase(ids.photo, { regions: Array(6).fill({ x: 0, y: 0, w: 0.05, h: 0.05 }) }).expect(
      400,
    );
    // Too small, outside the image, or covering most of it.
    await erase(ids.photo, { regions: [{ x: 0.1, y: 0.1, w: 0.001, h: 0.2 }] }).expect(400);
    await erase(ids.photo, { regions: [{ x: 0.9, y: 0.1, w: 0.2, h: 0.2 }] }).expect(400);
    await erase(ids.photo, { regions: [{ x: 0, y: 0, w: 0.9, h: 0.9 }] }).expect(400);
    await erase(ids.photo, { regions: [box], prompt: 'Vẽ thêm hoa' }).expect(400);
    expect(await code(ids.banned, { regions: [box] })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code(ids.text, { regions: [box] })).toBe('MEDIA_NOT_IMAGE');
    await http
      .post(`${C}/assets/${ids.photo}/ai-erase`)
      .send({ regions: [box] })
      .expect(401);
    expect(fake.requests.filter((r) => r.path.endsWith('/images/edits'))).toHaveLength(0);
    expect(await calls()).toHaveLength(0);
  });

  it('sends a mask of the image size, open only inside the rectangles', async () => {
    const r = (
      await erase(ids.photo, {
        regions: [box, { x: 0, y: 0, w: 0.1, h: 0.1 }],
        what: 'dây điện và ổ cắm',
      }).expect(201)
    ).body;
    ids.item = r.itemId;
    expect(r).toMatchObject({
      title: 'Áo thun trắng · AI xóa vật thừa',
      model: 'gpt-image-2.6-sunburst',
      quality: 'medium',
      costUsd: 0.1285,
    });
    const sent = fake.requests.at(-1)!.body;
    expect(sent).toMatchObject({ model: 'gpt-image-2.6-sunburst', size: 'auto', n: 1 });
    expect(sent.prompt).toContain('Remove this from the masked area: dây điện và ổ cắm.');
    expect(sent.prompt).toContain('Do not change anything outside the masked area');
    expect(sent.images).toEqual([
      { image_url: `data:image/png;base64,${png('a').toString('base64')}` },
    ]);

    // The mask: a PNG of 1080×1080 (the size of the source), 8-bit RGBA.
    const prefix = 'data:image/png;base64,';
    expect(sent.mask.image_url.startsWith(prefix)).toBe(true);
    const mask = Buffer.from(sent.mask.image_url.slice(prefix.length), 'base64');
    expect([mask.readUInt32BE(16), mask.readUInt32BE(20), mask[24], mask[25]]).toEqual([
      1080, 1080, 8, 6,
    ]);
    const idat = mask.indexOf(Buffer.from('IDAT', 'latin1'));
    const raw = inflateSync(mask.subarray(idat + 4, idat + 4 + mask.readUInt32BE(idat - 4)));
    const alpha = (x: number, y: number) => raw[y * (1 + 1080 * 4) + 1 + x * 4 + 3];
    // Inside the first rectangle (columns 540–809, rows 270–809) and the corner one: open.
    expect(alpha(540, 270)).toBe(0);
    expect(alpha(809, 809)).toBe(0);
    expect(alpha(50, 50)).toBe(0);
    // Just outside them, and far away: closed.
    expect(alpha(539, 270)).toBe(255);
    expect(alpha(810, 809)).toBe(255);
    expect(alpha(540, 810)).toBe(255);
    expect(alpha(108, 108)).toBe(255);
    expect(alpha(1079, 1079)).toBe(255);

    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'image', status: 'draft' });
    expect(item.tags.sort()).toEqual(['ai-erased', 'ai-image']);
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${ids.item}`;
    expect(version!.source_asset_ids).toEqual([ids.photo]);
    expect(version!.note).toContain('AI xóa “dây điện và ổ cắm” trong 2 vùng khoanh');
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.image_erase.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      assetId: ids.photo,
      what: 'dây điện và ổ cắm',
      regions: [box, { x: 0, y: 0, w: 0.1, h: 0.1 }],
      costUsd: 0.1285,
    });
  });

  it('works without saying what to erase, and an edit by description sends no mask', async () => {
    await erase(ids.photo, { regions: [box], quality: 'low', title: 'Áo, đã xóa nhãn' }).expect(
      201,
    );
    const sent = fake.requests.at(-1)!.body;
    expect(sent.quality).toBe('low');
    expect(sent.prompt).toContain('Remove the objects, text or marks inside the masked area.');
    await http
      .post(`${C}/assets/${ids.photo}/ai-edit`)
      .set(as())
      .send({ prompt: 'Đổi màu áo sang xanh' })
      .expect(201);
    expect(fake.requests.at(-1)!.body.mask).toBeUndefined();
  });

  it('records a failed call and makes no item when the provider refuses', async () => {
    fake.modes.a = '400';
    const r = (await erase(ids.photo, { regions: [box] }).expect(502)).body;
    expect(r.error.code).toBe('IMAGE_EDIT_PROVIDER_ERROR');
    fake.modes.a = 'ok';
    expect((await calls()).at(-1)).toMatchObject({ outcome: 'error', error_code: 'UPSTREAM' });
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(3);
  });
});
