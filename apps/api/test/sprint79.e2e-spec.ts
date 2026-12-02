import type { INestApplication } from '@nestjs/common';
import { inflateSync } from 'node:zlib';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 79 (Media AI): a cloud AI draws a new background around the product of an image (skill
 * img.replace_bg by description). A person marks one rectangle around the product; the mask is
 * closed inside it and open everywhere else, so the AI is told to draw only around the product.
 */
const OWNER = {
  email: 'owner79@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Vẽ Nền',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);

describe('Sprint 79 (e2e): a cloud AI draws a new background around the product', () => {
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-79' })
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

  const draw = (id: string, body: object) =>
    http.post(`${C}/assets/${id}/ai-background`).set(as()).send(body);
  const keep = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  const scene = 'mặt bàn gỗ sáng, nắng sớm chiếu từ bên trái';

  it('needs a provider, a usable image, a scene and a rectangle around the product', async () => {
    const code = async (id: string, body: object, status = 400) =>
      (await draw(id, body).expect(status)).body.error.code;
    expect(await code(ids.photo, { keep, scene })).toBe('IMAGE_EDIT_NO_PROVIDER');
    await provider('A', `${fake.baseUrl}/a`, secretRef);
    await draw(ids.photo, {}).expect(400);
    await draw(ids.photo, { keep }).expect(400);
    await draw(ids.photo, { keep, scene: 'a ' }).expect(400);
    await draw(ids.photo, { scene }).expect(400);
    await draw(ids.photo, { keep, scene: 'x'.repeat(501) }).expect(400);
    // The rectangle is too small, covers nearly all of the image, or leaves it.
    await draw(ids.photo, { keep: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, scene }).expect(400);
    await draw(ids.photo, { keep: { x: 0, y: 0, w: 0.96, h: 0.96 }, scene }).expect(400);
    await draw(ids.photo, { keep: { x: 0.8, y: 0.1, w: 0.4, h: 0.4 }, scene }).expect(400);
    // Several rectangles, a free prompt or a size are not taken.
    await draw(ids.photo, { keep: [keep], scene }).expect(400);
    await draw(ids.photo, { keep, scene, prompt: 'Vẽ thêm hoa' }).expect(400);
    await draw(ids.photo, { keep, scene, size: '1024x1024' }).expect(400);
    expect(await code(ids.banned, { keep, scene })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code(ids.text, { keep, scene })).toBe('MEDIA_NOT_IMAGE');
    await http.post(`${C}/assets/${ids.photo}/ai-background`).send({ keep, scene }).expect(401);
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(ids.photo, { keep, scene }, 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(fake.requests.filter((r) => r.path.endsWith('/images/edits'))).toHaveLength(0);
    expect(await calls()).toHaveLength(0);
  });

  it('sends a mask closed over the product and open everywhere else', async () => {
    const r = (await draw(ids.photo, { keep, scene }).expect(201)).body;
    ids.item = r.itemId;
    expect(r).toMatchObject({
      title: 'Áo thun trắng · AI vẽ nền',
      model: 'gpt-image-2.6-sunburst',
      quality: 'medium',
      costUsd: 0.1285,
    });
    const sent = fake.requests.at(-1)!.body;
    expect(sent).toMatchObject({ model: 'gpt-image-2.6-sunburst', size: 'auto', n: 1 });
    expect(sent.prompt).toContain(`New scene: ${scene}.`);
    expect(sent.prompt).toContain('do not change anything inside the protected area');
    expect(sent.prompt).toContain('Do not add text, logos, watermarks, people or other products.');
    expect(sent.images).toEqual([
      { image_url: `data:image/png;base64,${png('a').toString('base64')}` },
    ]);

    // The mask: a PNG of 1080×1080 (the size of the source), 8-bit RGBA.
    const prefix = 'data:image/png;base64,';
    const mask = Buffer.from(sent.mask.image_url.slice(prefix.length), 'base64');
    expect([mask.readUInt32BE(16), mask.readUInt32BE(20), mask[24], mask[25]]).toEqual([
      1080, 1080, 8, 6,
    ]);
    const idat = mask.indexOf(Buffer.from('IDAT', 'latin1'));
    const raw = inflateSync(mask.subarray(idat + 4, idat + 4 + mask.readUInt32BE(idat - 4)));
    const alpha = (x: number, y: number) => raw[y * (1 + 1080 * 4) + 1 + x * 4 + 3];
    // Inside the rectangle (columns and rows 270–809): closed, the product is kept.
    expect(alpha(270, 270)).toBe(255);
    expect(alpha(540, 540)).toBe(255);
    expect(alpha(809, 809)).toBe(255);
    // Just outside it and at the corners: open, the AI draws there.
    expect(alpha(269, 270)).toBe(0);
    expect(alpha(270, 269)).toBe(0);
    expect(alpha(810, 809)).toBe(0);
    expect(alpha(809, 810)).toBe(0);
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(1079, 1079)).toBe(0);

    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'image', status: 'draft' });
    expect(item.tags.sort()).toEqual(['ai-background', 'ai-image']);
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${ids.item}`;
    expect(version!.source_asset_ids).toEqual([ids.photo]);
    expect(version!.note).toContain(`Cảnh nền: ${scene}`);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.image_background.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ assetId: ids.photo, scene, keep, costUsd: 0.1285 });
    expect((await calls()).at(-1)).toMatchObject({
      model: 'gpt-image-2.6-sunburst',
      outcome: 'ok',
    });
  });

  it('takes the kind of AI, the quality and a title, and erasing still opens the inside', async () => {
    await draw(ids.photo, {
      keep,
      scene,
      model: 'gpt-image-2.6-flare',
      quality: 'low',
      title: 'Áo trên bàn gỗ',
    }).expect(201);
    const sent = fake.requests.at(-1)!.body;
    expect(sent).toMatchObject({ model: 'gpt-image-2.6-flare', quality: 'low' });
    const [row] =
      await db`SELECT title FROM content.items ORDER BY created_at DESC, id DESC LIMIT 1`;
    expect(row!.title).toBe('Áo trên bàn gỗ');

    await http
      .post(`${C}/assets/${ids.photo}/ai-erase`)
      .set(as())
      .send({ regions: [keep] })
      .expect(201);
    const prefix = 'data:image/png;base64,';
    const mask = Buffer.from(
      fake.requests.at(-1)!.body.mask.image_url.slice(prefix.length),
      'base64',
    );
    const idat = mask.indexOf(Buffer.from('IDAT', 'latin1'));
    const raw = inflateSync(mask.subarray(idat + 4, idat + 4 + mask.readUInt32BE(idat - 4)));
    const alpha = (x: number, y: number) => raw[y * (1 + 1080 * 4) + 1 + x * 4 + 3];
    expect(alpha(540, 540)).toBe(0);
    expect(alpha(0, 0)).toBe(255);
  });

  it('records a failed call and makes no item when the provider refuses', async () => {
    fake.modes.a = '400';
    const r = (await draw(ids.photo, { keep, scene }).expect(502)).body;
    expect(r.error.code).toBe('IMAGE_EDIT_PROVIDER_ERROR');
    fake.modes.a = 'ok';
    expect((await calls()).at(-1)).toMatchObject({ outcome: 'error', error_code: 'UPSTREAM' });
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(3);
  });
});
