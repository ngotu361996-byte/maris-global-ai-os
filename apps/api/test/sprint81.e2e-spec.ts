import type { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 81 (Media AI, Sprint E): the video a cloud AI (Kling) makes from an image can be given a
 * second image of the library to end on. Only the model whose API takes a last frame accepts it;
 * the run, the audit and the draft item all keep which image that was. A local stand-in plays
 * Kling, so no test calls the real service or spends money.
 */
const OWNER = {
  email: 'owner81@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Ảnh Cuối',
};
const pngOf = (w: number, h: number, tag: string) => {
  const head = Buffer.from(
    '89504e470d0a1a0a0000000d494844520000000000000000080600000000000000' +
      '0000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
    'hex',
  );
  head.writeUInt32BE(w, 16);
  head.writeUInt32BE(h, 20);
  return Buffer.concat([head, Buffer.from(tag)]);
};
// The smallest file the store reads as an MP4 video.
const MP4 = Buffer.concat([
  Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
  Buffer.from('00000008667265650000000c6d646174deadbeef', 'hex'),
]);

describe('Sprint 81 (e2e): the AI video can end on a second image', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { first: '', last: '', small: '', banned: '', gif: '', other: '', run: '' };

  // The stand-in for Kling.
  let kling: Server;
  let base = '';
  const seen: { method: string; path: string; auth: string; body: any }[] = [];
  const state = {
    create: 'ok' as 'ok' | 'no-units' | 'bad-key',
    task: { status: 'submitted', message: '', outputs: [] as object[], usage: {} as object },
    video: MP4 as Buffer,
  };

  const start = (id: string, body: object) =>
    http.post(`${C}/assets/${id}/ai-video`).set(as()).send(body);
  const refresh = (id: string) => http.post(`${C}/ai-videos/${id}/refresh`).set(as());
  const list = async (id: string) =>
    (await http.get(`${C}/assets/${id}/ai-video`).set(as()).expect(200)).body;

  beforeAll(async () => {
    await resetDatabase();
    kling = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const path = req.url ?? '';
        seen.push({
          method: req.method ?? '',
          path,
          auth: String(req.headers.authorization ?? ''),
          body: raw ? JSON.parse(raw) : null,
        });
        const json = (status: number, body: object) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (path === '/files/video.mp4') {
          res.setHeader('content-type', 'video/mp4');
          return res.end(state.video);
        }
        if (req.method === 'POST' && path.startsWith('/image-to-video/')) {
          if (state.create === 'no-units')
            return json(429, { code: 1102, message: 'resource pack exhausted', request_id: 'r' });
          if (state.create === 'bad-key')
            return json(401, { code: 1002, message: 'Authorization is invalid', request_id: 'r' });
          return json(200, {
            code: 0,
            message: 'SUCCEED',
            request_id: 'r',
            data: { id: 'task-81', status: 'submitted', create_time: 1, update_time: 1 },
          });
        }
        if (req.method === 'GET' && path.startsWith('/tasks?task_ids='))
          return json(200, {
            code: 0,
            message: 'SUCCEED',
            request_id: 'r',
            data: [{ id: 'task-81', ...state.task }],
          });
        json(404, { code: 1202, message: 'no such method', request_id: 'r' });
      });
    });
    await new Promise<void>((r) => kling.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(kling.address() as AddressInfo).port}`;

    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true', KLING_API_URL: base });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const up = async (query: string, name: string, data: Buffer) =>
      (
        await http
          .post(`${C}/assets/upload?${query}`)
          .set(as())
          .set('Content-Type', 'application/octet-stream')
          .set('X-File-Name', encodeURIComponent(name))
          .send(data)
          .expect(201)
      ).body.id as string;
    ids.first = await up(
      'rightsStatus=owned&title=Phao trên bờ',
      'dau.png',
      pngOf(1080, 1080, 'a'),
    );
    ids.last = await up(
      'rightsStatus=owned&title=Phao dưới nước',
      'cuoi.png',
      pngOf(1080, 1080, 'b'),
    );
    ids.small = await up('rightsStatus=owned&title=Ảnh nhỏ', 'nho.png', pngOf(200, 200, 'c'));
    ids.banned = await up(
      'rightsStatus=restricted&title=Ảnh cấm dùng',
      'cam.png',
      pngOf(1080, 1080, 'd'),
    );
    ids.gif = await up(
      'rightsStatus=owned&title=Ảnh động',
      'dong.gif',
      Buffer.from('474946383961380438040000002c00000000380438040000020000', 'hex'),
    );
    await http
      .post('/api/v1/secrets')
      .set(as())
      .send({ name: 'kling.api_key', value: 'kling-key-81' })
      .expect(201);

    // An image of another company, put there outside the API.
    const [me] = await db`SELECT id FROM identity.users WHERE email = ${OWNER.email}`;
    const other = '01900000-0000-7000-8000-0000000081b1';
    ids.other = '01900000-0000-7000-8000-0000000081b2';
    await db`INSERT INTO identity.tenants (id, name, slug) VALUES (${other}, 'Khác 81', 'khac-81')`;
    await db`
      INSERT INTO content.assets
        (id, tenant_id, title, kind, file_name, mime, size_bytes, storage_key, content_sha256, source,
         rights_status, created_by)
      VALUES (${ids.other}, ${other}, 'Ảnh của công ty khác', 'image', 'khac.png', 'image/png', 100,
              'khong-co', ${'0'.repeat(64)}, 'upload', 'owned', ${me!.id})`;
    // Several uploads: more than the 5 seconds a hook gets when the whole suite is running.
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await new Promise<void>((r) => kling.close(() => r()));
    await db.end();
  });

  const ok = { prompt: 'Phao rơi từ bờ xuống nước', model: 'kling-4.0' };

  it('takes an end image only where Kling does, and only an image that may be sent', async () => {
    const code = async (body: object, status = 400) =>
      (await start(ids.first, body).expect(status)).body.error.code;
    // The cheaper model makes a video from the first frame only.
    expect(await code({ prompt: ok.prompt, endAssetId: ids.last })).toBe('VALIDATION_FAILED');
    expect(await code({ ...ok, endAssetId: 'khong-phai-ma' })).toBe('VALIDATION_FAILED');
    expect(await code({ ...ok, endAssetId: ids.first })).toBe('VIDEO_GEN_SAME_IMAGE');
    expect(await code({ ...ok, endAssetId: ids.banned })).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code({ ...ok, endAssetId: ids.gif })).toBe('VIDEO_GEN_FORMAT');
    expect(await code({ ...ok, endAssetId: ids.small })).toBe('VIDEO_GEN_IMAGE_SHAPE');
    expect(await code({ ...ok, endAssetId: '019b0000-0000-7000-8000-000000000000' }, 404)).toBe(
      'CONTENT_NOT_FOUND',
    );
    expect(await code({ ...ok, endAssetId: ids.other }, 404)).toBe('CONTENT_NOT_FOUND');
    expect(seen).toHaveLength(0);
    expect((await list(ids.first)).runs).toHaveLength(0);
  });

  it('sends both images to Kling in order and keeps which image ends the video', async () => {
    const r = (await start(ids.first, { ...ok, endAssetId: ids.last }).expect(201)).body;
    ids.run = r.id;
    expect(r).toMatchObject({
      assetId: ids.first,
      endAssetId: ids.last,
      model: 'kling-4.0',
      status: 'submitted',
      // The same price by the second as without an end image.
      costUsd: 0.785,
    });
    expect(seen).toHaveLength(1);
    const sent = seen[0]!;
    expect(sent.path).toBe('/image-to-video/kling-4.0');
    expect(sent.auth).toBe('Bearer kling-key-81');
    const types = sent.body.contents.map((c: { type: string }) => c.type);
    expect(types).toEqual(['prompt', 'first_frame', 'last_frame']);
    const bytes = (i: number) => Buffer.from(sent.body.contents[i].url, 'base64');
    expect(bytes(1).equals(pngOf(1080, 1080, 'a'))).toBe(true);
    expect(bytes(2).equals(pngOf(1080, 1080, 'b'))).toBe(true);
    const [row] = await db`
      SELECT end_asset_id FROM content.video_generations WHERE id = ${r.id}`;
    expect(row!.end_asset_id).toBe(ids.last);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.video_gen.started' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ runId: r.id, endAssetId: ids.last });
    expect((await list(ids.first)).runs[0].endAssetId).toBe(ids.last);
  });

  it('traces the finished video to both images', async () => {
    state.task = {
      status: 'succeeded',
      message: '',
      outputs: [{ type: 'video', url: `${base}/files/video.mp4` }],
      usage: { output_duration: '5' },
    };
    const done = (await refresh(ids.run).expect(200)).body;
    expect(done).toMatchObject({ status: 'succeeded', endAssetId: ids.last });
    const [version] = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${done.itemId}`;
    expect(version!.source_asset_ids).toEqual([ids.first, ids.last]);
    expect(version!.note).toContain('từ ảnh “Phao trên bờ”, kết thúc ở ảnh “Phao dưới nước”');
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.video_gen.created' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({ assetId: ids.first, endAssetId: ids.last });
  });

  it('still makes a video from one image, with nothing said about an end', async () => {
    state.task = { status: 'submitted', message: '', outputs: [], usage: {} };
    seen.length = 0;
    const r = (await start(ids.first, { prompt: 'Phao nổi nhẹ' }).expect(201)).body;
    expect(r.endAssetId).toBeNull();
    const types = seen[0]!.body.contents.map((c: { type: string }) => c.type);
    expect(types).toEqual(['prompt', 'first_frame']);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.video_gen.started' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC, id DESC LIMIT 1`;
    expect(audit!.metadata).not.toHaveProperty('endAssetId');
  });
});
