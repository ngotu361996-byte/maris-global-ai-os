import type { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 77 (Media AI, Sprint E): a cloud AI (Kling) makes a short video from an image of the
 * library (skill vid.image_to_video). The run is started with the company's own Kling API key from
 * the Secret Vault, asked about until it is done, and the video becomes a draft item traced to the
 * image. A local stand-in plays Kling, so no test calls the real service or spends money.
 */
const OWNER = {
  email: 'owner77@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ cửa hàng',
  tenantName: 'Công ty Video AI',
};
// PNG headers: 1080×1080, 200×200 and 300×900 (1:3, narrower than Kling takes).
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

describe('Sprint 77 (e2e): a cloud AI makes a video from an image', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const ids = { photo: '', small: '', narrow: '', banned: '', run: '', item: '' };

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
            data: { id: 'task-77', status: 'submitted', create_time: 1, update_time: 1 },
          });
        }
        if (req.method === 'GET' && path.startsWith('/tasks?task_ids='))
          return json(200, {
            code: 0,
            message: 'SUCCEED',
            request_id: 'r',
            data: [{ id: 'task-77', ...state.task }],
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
    ids.photo = await up(
      'rightsStatus=owned&title=Phao câu đỏ',
      'phao.png',
      pngOf(1080, 1080, 'a'),
    );
    ids.small = await up('rightsStatus=owned&title=Ảnh nhỏ', 'nho.png', pngOf(200, 200, 'b'));
    ids.narrow = await up('rightsStatus=owned&title=Ảnh hẹp', 'hep.png', pngOf(300, 900, 'c'));
    ids.banned = await up(
      'rightsStatus=restricted&title=Ảnh cấm dùng',
      'cam.png',
      pngOf(1080, 1080, 'd'),
    );
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((r) => kling.close(() => r()));
    await db.end();
  });

  it('needs the Kling key, a usable image and a request Kling can take', async () => {
    const code = async (id: string, body: object, status = 400) =>
      (await start(id, body).expect(status)).body.error.code;
    const ok = { prompt: 'Phao nổi nhẹ trên mặt nước' };
    expect(await list(ids.photo)).toEqual({ ready: false, runs: [] });
    expect(await code(ids.photo, ok)).toBe('VIDEO_GEN_NO_KEY');
    await http
      .post('/api/v1/secrets')
      .set(as())
      .send({ name: 'kling.api_key', value: 'kling-key-77' })
      .expect(201);
    expect((await list(ids.photo)).ready).toBe(true);

    await start(ids.photo, {}).expect(400);
    await start(ids.photo, { ...ok, durationSec: 2 }).expect(400);
    await start(ids.photo, { ...ok, durationSec: 16 }).expect(400);
    await start(ids.photo, { ...ok, model: 'kling-9' }).expect(400);
    // The cheaper model has no 1080p.
    await start(ids.photo, { ...ok, model: 'kling-4.0-flash', resolution: '1080p' }).expect(400);
    expect(await code(ids.banned, ok)).toBe('MEDIA_RIGHTS_RESTRICTED');
    expect(await code(ids.small, ok)).toBe('VIDEO_GEN_IMAGE_SHAPE');
    expect(await code(ids.narrow, ok)).toBe('VIDEO_GEN_IMAGE_SHAPE');
    await http.post(`${C}/assets/${ids.photo}/ai-video`).send(ok).expect(401);
    expect(seen).toHaveLength(0);
  });

  it('says in plain words why Kling refused, and keeps no run', async () => {
    state.create = 'no-units';
    const r = (await start(ids.photo, { prompt: 'Phao nổi nhẹ' }).expect(502)).body;
    expect(r.error.code).toBe('VIDEO_GEN_PROVIDER_ERROR');
    expect(r.error.message).toContain('gói tài nguyên Kling đã hết');
    state.create = 'bad-key';
    expect(
      (await start(ids.photo, { prompt: 'Phao nổi nhẹ' }).expect(502)).body.error.message,
    ).toContain('API key không đúng');
    state.create = 'ok';
    expect((await list(ids.photo)).runs).toHaveLength(0);
  });

  it('sends the image and the words to Kling and keeps the run with its estimate', async () => {
    seen.length = 0;
    const r = (
      await start(ids.photo, {
        prompt: 'Phao nổi nhẹ trên mặt nước, máy quay đứng yên',
        durationSec: 5,
      }).expect(201)
    ).body;
    ids.run = r.id;
    expect(r).toMatchObject({
      assetId: ids.photo,
      model: 'kling-4.0-flash',
      resolution: '720p',
      durationSec: 5,
      status: 'submitted',
      itemId: null,
      costUsd: 0.47,
    });
    expect(seen).toHaveLength(1);
    const sent = seen[0]!;
    expect(sent.method).toBe('POST');
    expect(sent.path).toBe('/image-to-video/kling-4.0-flash');
    expect(sent.auth).toBe('Bearer kling-key-77');
    expect(sent.body.contents[0]).toEqual({
      type: 'prompt',
      text: 'Phao nổi nhẹ trên mặt nước, máy quay đứng yên',
    });
    expect(sent.body.contents[1].type).toBe('first_frame');
    expect(Buffer.from(sent.body.contents[1].url, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(sent.body.settings).toEqual({ resolution: '720p', duration: 5 });
    expect(sent.body.options.external_task_id).toBe(r.id);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.video_gen.started' AND tenant_id = ${tenantId}`;
    expect(audit!.metadata).toMatchObject({
      runId: r.id,
      providerTask: 'task-77',
      estimateUsd: 0.47,
    });
    // The key never reaches what a person can read back.
    expect(JSON.stringify(await list(ids.photo))).not.toContain('kling-key-77');
  });

  it('follows the run while Kling works on it', async () => {
    expect((await refresh(ids.run).expect(200)).body.status).toBe('submitted');
    state.task.status = 'processing';
    expect((await refresh(ids.run).expect(200)).body.status).toBe('processing');
    expect(seen.at(-1)!.path).toBe('/tasks?task_ids=task-77');
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(0);
  });

  it('brings the finished video in as a draft item traced to the image', async () => {
    state.task = {
      status: 'succeeded',
      message: '',
      outputs: [{ type: 'video', id: 'v1', url: `${base}/files/video.mp4`, duration: '5.1' }],
      usage: { output_duration: '5' },
    };
    // Two people asking at once still make one item.
    const [a, b] = await Promise.all([refresh(ids.run), refresh(ids.run)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).toMatchObject({ status: 'succeeded', costUsd: 0.47 });
    expect(b.body.itemId).toBe(a.body.itemId);
    ids.item = a.body.itemId;
    const item = (await http.get(`${C}/items/${ids.item}`).set(as()).expect(200)).body;
    expect(item).toMatchObject({ kind: 'video', status: 'draft', title: 'Phao câu đỏ · AI video' });
    expect(item.tags).toEqual(['ai-video']);
    const versions = await db`
      SELECT source_asset_ids, note FROM content.item_versions WHERE item_id = ${ids.item}`;
    expect(versions).toHaveLength(1);
    expect(versions[0]!.source_asset_ids).toEqual([ids.photo]);
    expect(versions[0]!.note).toContain('Video do AI làm từ ảnh “Phao câu đỏ”');
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(1);
    const audits = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.video_gen.created' AND tenant_id = ${tenantId}`;
    expect(audits).toHaveLength(1);
    expect(audits[0]!.metadata).toMatchObject({
      runId: ids.run,
      assetId: ids.photo,
      costUsd: 0.47,
    });

    // A finished run is not asked about again.
    const before = seen.length;
    expect((await refresh(ids.run).expect(200)).body.itemId).toBe(ids.item);
    expect(seen).toHaveLength(before);
    const file = await http.get(`${C}/items/${ids.item}/versions/1/file`).set(as()).expect(200);
    expect(file.headers['content-type']).toContain('video/mp4');
  });

  it('keeps the reason when Kling fails, and refuses what is not a video', async () => {
    state.task = { status: 'submitted', message: '', outputs: [], usage: {} };
    const run = (
      await start(ids.photo, {
        prompt: 'Phao lướt nhanh',
        model: 'kling-4.0',
        resolution: '1080p',
      }).expect(201)
    ).body;
    expect(run.costUsd).toBe(1.175);
    expect(seen.at(-1)!.path).toBe('/image-to-video/kling-4.0');

    state.task = {
      status: 'succeeded',
      message: '',
      outputs: [{ type: 'video', url: `${base}/files/video.mp4` }],
      usage: {},
    };
    state.video = Buffer.from('đây không phải video');
    const r = (await refresh(run.id).expect(502)).body;
    expect(r.error.code).toBe('VIDEO_GEN_DOWNLOAD_FAILED');
    state.video = MP4;

    state.task = {
      status: 'failed',
      message: 'Risk control: unsafe content',
      outputs: [],
      usage: {},
    };
    const failed = (await refresh(run.id).expect(200)).body;
    expect(failed).toMatchObject({
      status: 'failed',
      message: 'Risk control: unsafe content',
      itemId: null,
      costUsd: null,
    });
    const runs = (await list(ids.photo)).runs;
    expect(runs.map((x: { status: string }) => x.status)).toEqual(['failed', 'succeeded']);
    const [n] =
      await db`SELECT count(*)::int AS n FROM content.items WHERE tenant_id = ${tenantId}`;
    expect(n!.n).toBe(1);
    await refresh('019b0000-0000-7000-8000-000000000000').expect(404);
  });
});
