import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 72 (Media AI, Sprint D): a cloud AI redraws an image of the library from a description
 * (skill img.edit_prompt). The call is paid, so it is recorded with its cost; the result is a new
 * item in draft, tagged as made by AI and traced to its source. The source is never changed.
 */
const OWNER = {
  email: 'owner72@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Sửa Ảnh',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);

describe('Sprint 72 (e2e): a cloud AI edits an image from a description', () => {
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-72' })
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

  it('needs an OpenAI provider, a usable image and a description', async () => {
    const code = async (id: string, body: object, status = 400) =>
      (await edit(id, body).expect(status)).body.error.code;
    expect(await code(ids.photo, { prompt: 'Đổi màu áo sang xanh' })).toBe(
      'IMAGE_EDIT_NO_PROVIDER',
    );
    await provider('A', `${fake.baseUrl}/a`, secretRef);
    await edit(ids.photo, {}).expect(400);
    await edit(ids.photo, { prompt: 'a' }).expect(400);
    await edit(ids.photo, { prompt: 'Đổi màu áo', model: 'dall-e-3' }).expect(400);
    await edit(ids.photo, { prompt: 'Đổi màu áo', quality: 'ultra' }).expect(400);
    await edit(ids.photo, { prompt: 'Đổi màu áo', size: '4096x4096' }).expect(400);
    expect(await code(ids.banned, { prompt: 'Đổi màu áo' })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code(ids.text, { prompt: 'Đổi màu áo' })).toBe('MEDIA_NOT_IMAGE');
    await edit('00000000-0000-4000-8000-000000000000', { prompt: 'Đổi màu áo' }).expect(404);
    await http.post(`${C}/assets/${ids.photo}/ai-edit`).send({ prompt: 'Đổi màu áo' }).expect(401);
    // Nothing was sent to the provider, and nothing was recorded as spent.
    expect(fake.requests.filter((r) => r.path.endsWith('/images/edits'))).toHaveLength(0);
    expect(await calls()).toHaveLength(0);
  });

  it('sends the image and the words, and keeps the result as a draft item made by AI', async () => {
    const r = (
      await edit(ids.photo, { prompt: '  Đổi màu áo sang xanh dương  ', quality: 'low' }).expect(
        201,
      )
    ).body;
    ids.item = r.itemId;
    expect(r).toMatchObject({
      title: 'Áo thun trắng · AI sửa',
      model: 'gpt-image-2.6-flare',
      quality: 'low',
      width: 1024,
      height: 1536,
      // 100 text and 1000 image tokens in, 4000 image tokens out.
      costUsd: 0.1285,
    });

    const [sent] = fake.requests.filter((x) => x.path.endsWith('/images/edits'));
    expect(sent!.path).toBe('/a/images/edits');
    expect(sent!.headers.authorization).toBe('Bearer sk-fake-key-72');
    expect(sent!.body).toMatchObject({
      model: 'gpt-image-2.6-flare',
      prompt: 'Đổi màu áo sang xanh dương',
      quality: 'low',
      size: 'auto',
      output_format: 'png',
      n: 1,
    });
    expect(sent!.body.images).toEqual([
      { image_url: `data:image/png;base64,${png('a').toString('base64')}` },
    ]);

    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'image', status: 'draft', tags: ['ai-image'] });
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${ids.item}`;
    expect(version!.source_asset_ids).toEqual([ids.photo]);
    expect(version!.note).toContain('Đổi màu áo sang xanh dương');
    expect(await calls()).toEqual([
      expect.objectContaining({
        model: 'gpt-image-2.6-flare',
        outcome: 'ok',
        cost_usd: '0.128500',
        input_tokens: 1100,
        output_tokens: 4000,
      }),
    ]);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.image_edit.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      assetId: ids.photo,
      model: 'gpt-image-2.6-flare',
      quality: 'low',
      prompt: 'Đổi màu áo sang xanh dương',
      costUsd: 0.1285,
    });
    // The source image is as it was.
    const source = await http.get(`${C}/assets/${ids.photo}/file`).set(as()).buffer().expect(200);
    expect(Buffer.compare(source.body as Buffer, png('a'))).toBe(0);
  });

  it('takes the chosen model, size and title', async () => {
    const r = (
      await edit(ids.photo, {
        prompt: 'Thêm nền bãi biển',
        model: 'gpt-image-2.6-sunburst',
        quality: 'high',
        size: '1024x1536',
        title: 'Áo trên bãi biển',
      }).expect(201)
    ).body;
    expect(r).toMatchObject({ title: 'Áo trên bãi biển', model: 'gpt-image-2.6-sunburst' });
    expect(fake.requests.at(-1)!.body).toMatchObject({
      model: 'gpt-image-2.6-sunburst',
      quality: 'high',
      size: '1024x1536',
    });
  });

  it('records a failed call and makes no item when the provider refuses or sends no image', async () => {
    const items = async () =>
      (await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`)[0]!.n;
    const before = await items();
    fake.modes.a = '400';
    const refused = (await edit(ids.photo, { prompt: 'Một yêu cầu bị từ chối' }).expect(502)).body;
    expect(refused.error.code).toBe('IMAGE_EDIT_PROVIDER_ERROR');
    expect(refused.error.message).toContain('fake 400');
    fake.modes.a = 'ok';
    fake.imageReply = () => ({ data: [] });
    await edit(ids.photo, { prompt: 'Không có ảnh trả về' }).expect(502);
    // An answer that is not an image was still paid for: the call is kept with its cost.
    fake.imageReply = () => ({
      data: [{ b64_json: Buffer.from('không phải ảnh').toString('base64') }],
      usage: { input_tokens: 10, output_tokens: 100 },
    });
    await edit(ids.photo, { prompt: 'Trả về thứ không phải ảnh' }).expect(502);
    fake.imageReply = undefined;
    expect(await items()).toBe(before);
    const rows = await calls();
    expect(rows.slice(2).map((c) => [c.outcome, c.error_code])).toEqual([
      ['error', 'UPSTREAM'],
      ['error', 'UPSTREAM'],
      ['error', 'NOT_IMAGE'],
    ]);
    // Without the split of input tokens, all of them count at the image price.
    expect(rows[4]!.cost_usd).toBe('0.003080');
  });

  it('does nothing while the Emergency Stop is on', async () => {
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    const n = fake.requests.length;
    const r = await edit(ids.photo, { prompt: 'Đổi màu áo sang đỏ' }).expect(423);
    expect(r.body.error.code).toBe('EMERGENCY_STOP');
    expect(fake.requests.length).toBe(n);
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
  });
});
