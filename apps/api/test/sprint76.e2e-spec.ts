import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeAi } from './fake-ai';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 76 (Media AI, Sprint E): an AI that looks at pictures compares an image item with the
 * image it was made from (skill qa.visual). What it finds is kept for that version and shows as
 * warnings in the automatic quality checks; it never stops a person sending the item on.
 */
const OWNER = {
  email: 'owner76@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty So Ảnh',
};
const PNG_HEX =
  '89504e470d0a1a0a0000000d49484452000004380000043808060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
const png = (tag: string) => Buffer.concat([Buffer.from(PNG_HEX, 'hex'), Buffer.from(tag)]);

describe('Sprint 76 (e2e): an AI compares an image item with its source', () => {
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
        .send({ name: 'fake.api_key', value: 'sk-fake-key-76' })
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

  const check = (id: string) => http.post(`${C}/items/${id}/visual-check`).set(as()).send({});
  const FOUND = {
    verdict: 'changed',
    findings: [
      { kind: 'text', note: 'Chữ “GIẢM 20%” ở góc trên bên phải thành “GIAM 2O%”.' },
      { kind: 'product', note: 'Cổ áo từ cổ tròn thành cổ tim.' },
      { kind: 'smell', note: '  Có   vệt nhòe ở mép trái. ' },
      { kind: 'logo', note: '' },
    ],
    summary: 'Chữ khuyến mãi và cổ áo đã bị đổi.',
  };
  const ownItem = { id: '', plain: '' };

  it('needs an image item with a source image and a provider', async () => {
    const code = async (id: string, status = 400) =>
      (await check(id).expect(status)).body.error.code;
    // An image item uploaded by hand has no source to compare with.
    ownItem.plain = (
      await http
        .post(`${C}/items`)
        .set(as())
        .send({ title: 'Ảnh tự tải', kind: 'image' })
        .expect(201)
    ).body.id;
    await upload(`${C}/items/${ownItem.plain}/versions/upload`, 'tu-tai.png', png('z')).expect(201);
    expect(await code(ownItem.plain)).toBe('VISUAL_NO_SOURCE');
    const text = (
      await http
        .post(`${C}/items`)
        .set(as())
        .send({ title: 'Bài viết', kind: 'text', body: 'Nội dung bài viết đủ dài.' })
        .expect(201)
    ).body.id;
    expect(await code(text)).toBe('VISUAL_NOT_IMAGE');

    await provider('A', `${fake.baseUrl}/a`, secretRef);
    ownItem.id = (
      await http
        .post(`${C}/assets/${ids.photo}/ai-edit`)
        .set(as())
        .send({ prompt: 'Đổi nền thành mặt bàn gỗ' })
        .expect(201)
    ).body.itemId;
    await http.post(`${C}/items/${ownItem.id}/visual-check`).send({}).expect(401);
    await http.post('/api/v1/ai/emergency-stop').set(as()).send({}).expect(200);
    expect(await code(ownItem.id, 423)).toBe('EMERGENCY_STOP');
    await http.delete('/api/v1/ai/emergency-stop').set(as()).expect(200);
    expect(fake.requests.filter((r) => r.path.endsWith('/chat/completions'))).toHaveLength(0);
    const before = (await http.get(`${C}/items/${ownItem.id}`).set(as()).expect(200)).body;
    expect(before.visualCheck).toBeNull();
    expect(before.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'))).toEqual(
      [],
    );
  });

  it('shows the AI both images and keeps what it finds as warnings of the quality checks', async () => {
    fake.reply = () => `Kết quả:\n${JSON.stringify(FOUND)}`;
    const r = (await check(ownItem.id).expect(201)).body;
    const sent = fake.requests.at(-1)!;
    expect(sent.path).toBe('/a/chat/completions');
    const [system, user] = sent.body.messages;
    expect(system.content).toContain('ẢNH GỐC');
    // The AI is told to look for marks that are only in the new image and to be specific.
    expect(system.content).toContain('vệt màu, đốm, vùng loang hoặc vật lạ có trong ảnh mới');
    expect(system.content).toContain('Không viết chung chung');
    expect(system.content).toContain('“bóng ma” lặp lại sản phẩm');
    expect(user.content[0].text).toContain('Ghi chú của người làm về ảnh mới');
    expect(user.content[0].text).toContain('Đổi nền thành mặt bàn gỗ');
    // The source first, then the new image.
    expect(user.content).toHaveLength(3);
    expect(user.content[1].image_url.url).toBe(
      `data:image/png;base64,${png('a').toString('base64')}`,
    );
    expect(user.content[2].image_url.url.startsWith('data:image/png;base64,')).toBe(true);
    expect(user.content[2].image_url.url).not.toBe(user.content[1].image_url.url);

    expect(r.visualCheck).toMatchObject({
      version: 1,
      sourceAssetId: ids.photo,
      verdict: 'changed',
      summary: 'Chữ khuyến mãi và cổ áo đã bị đổi.',
      findings: [
        { kind: 'text', note: 'Chữ “GIẢM 20%” ở góc trên bên phải thành “GIAM 2O%”.' },
        { kind: 'product', note: 'Cổ áo từ cổ tròn thành cổ tim.' },
        { kind: 'other', note: 'Có vệt nhòe ở mép trái.' },
      ],
    });
    expect(r.qa.status).toBe('warning');
    const visual = r.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'));
    expect(visual.map((c: { code: string; level: string }) => [c.code, c.level])).toEqual([
      ['VISUAL_TEXT', 'warning'],
      ['VISUAL_PRODUCT', 'warning'],
      ['VISUAL_OTHER', 'warning'],
    ]);
    expect(visual[0].message).toBe(
      'AI so với ảnh gốc – Chữ: Chữ “GIẢM 20%” ở góc trên bên phải thành “GIAM 2O%”.',
    );

    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.visual_checked' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      version: 1,
      sourceAssetId: ids.photo,
      verdict: 'changed',
      findings: ['text', 'product', 'other'],
    });
    const rows = await calls();
    expect(rows.at(-1)).toMatchObject({ model: 'A-model', outcome: 'ok', input_tokens: 1000 });

    // Warnings do not stop the item being sent for review; the audit keeps their codes.
    await http.post(`${C}/items/${ownItem.id}/submit`).set(as()).send({}).expect(200);
    const [submitted] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.item.submitted' AND tenant_id = ${tenantId}`;
    expect(submitted!.metadata.qa.codes).toEqual(
      expect.arrayContaining(['VISUAL_TEXT', 'VISUAL_PRODUCT', 'VISUAL_OTHER']),
    );
  });

  it('replaces the findings when asked again, and a clean answer leaves no warning', async () => {
    fake.reply = () => JSON.stringify({ verdict: 'same', findings: [], summary: 'Không khác.' });
    const r = (await check(ownItem.id).expect(201)).body;
    expect(r.visualCheck).toMatchObject({ verdict: 'same', findings: [], summary: 'Không khác.' });
    expect(r.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'))).toEqual([]);
    const [n] = await db`SELECT count(*)::int AS n FROM content.visual_checks`;
    expect(n!.n).toBe(1);

    // "same" with differences listed is read as the differences say.
    fake.reply = () =>
      JSON.stringify({
        verdict: 'same',
        findings: [{ kind: 'artifact', note: 'Tay có sáu ngón.' }],
      });
    const odd = (await check(ownItem.id).expect(201)).body;
    expect(odd.visualCheck).toMatchObject({ verdict: 'minor', summary: '' });
    expect(odd.qa.checks.at(-1)).toMatchObject({ code: 'VISUAL_ARTIFACT', level: 'warning' });
  });

  it('prefers a model the Model Registry marks as reading images', async () => {
    const [prov] = await db`SELECT id FROM ai.providers WHERE tenant_id = ${tenantId}`;
    await http
      .post('/api/v1/ai/models')
      .set(as())
      .send({ providerId: prov!.id, model: 'A-coder', capabilities: ['coding'] })
      .expect(201);
    fake.reply = () =>
      JSON.stringify({
        verdict: 'same',
        findings: [{ kind: 'artifact', note: 'Tay có sáu ngón.' }],
      });
    await check(ownItem.id).expect(201);
    expect(fake.requests.at(-1)!.body.model).toBe('A-model');
    await http
      .post('/api/v1/ai/models')
      .set(as())
      .send({ providerId: prov!.id, model: 'A-vision', capabilities: ['vision', 'chat'] })
      .expect(201);
    const r = (await check(ownItem.id).expect(201)).body;
    expect(fake.requests.at(-1)!.body.model).toBe('A-vision');
    expect(r.visualCheck.model).toBe('A-vision');
    expect((await calls()).at(-1)).toMatchObject({ model: 'A-vision', outcome: 'ok' });
  });

  it('keeps the earlier findings when the AI answers nonsense or fails', async () => {
    fake.reply = () => 'Tôi không xem được ảnh.';
    expect((await check(ownItem.id).expect(502)).body.error.code).toBe('VISUAL_AI_UNREADABLE');
    fake.reply = () => JSON.stringify({ verdict: 'maybe', findings: [] });
    expect((await check(ownItem.id).expect(502)).body.error.code).toBe('VISUAL_AI_UNREADABLE');
    fake.modes.a = '400';
    expect((await check(ownItem.id).expect(502)).body.error.code).toBe('VISUAL_AI_FAILED');
    fake.modes.a = 'ok';
    const rows = await calls();
    expect(rows.at(-1)).toMatchObject({ outcome: 'error' });
    const kept = (await http.get(`${C}/items/${ownItem.id}`).set(as()).expect(200)).body;
    expect(kept.visualCheck).toMatchObject({ verdict: 'minor' });
  });

  it('a new version starts with no findings', async () => {
    // Back to draft so a version can be added.
    await http
      .post(`${C}/items/${ownItem.id}/reject`)
      .set(as())
      .send({ note: 'Sửa chữ' })
      .expect(200);
    await upload(`${C}/items/${ownItem.id}/versions/upload`, 'ban-2.png', png('v2')).expect(201);
    const next = (await http.get(`${C}/items/${ownItem.id}`).set(as()).expect(200)).body;
    expect(next.currentVersion).toBe(2);
    expect(next.visualCheck).toBeNull();
    expect(next.qa.checks.filter((c: { code: string }) => c.code.startsWith('VISUAL_'))).toEqual(
      [],
    );
  });
});
