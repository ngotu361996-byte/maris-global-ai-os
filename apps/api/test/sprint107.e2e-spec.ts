import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 107 (Media AI): work starts from a folder of the source library. The videos of a product
 * are uploaded into one folder, each is sent to be split into scenes right away, and the frame that
 * makes videos lists the videos of that folder, ticked. The page only uses existing paths; this
 * checks the flow it relies on.
 */
const OWNER = {
  email: 'owner107@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Thư mục video',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);

describe('Sprint 107 (e2e): working from a folder of videos', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let folder = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const upload = async (query: string, name: string, data: Buffer) =>
    (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned${query}`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent(name))
        .send(data)
        .expect(201)
    ).body as { id: string; kind: string; folderId: string | null };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    folder = (
      await http
        .post(`${C}/folders`)
        .set(as())
        .send({ library: 'source', name: 'Máy câu DC' })
        .expect(201)
    ).body.id;
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('uploads several videos into one folder and splits each into scenes right away', async () => {
    const inFolder = [
      await upload(`&folderId=${folder}`, 'may-cau-1.mp4', mp4('a')),
      await upload(`&folderId=${folder}`, 'may-cau-2.mp4', mp4('b')),
    ];
    const photo = await upload(`&folderId=${folder}`, 'bia.png', PNG);
    const elsewhere = await upload('', 'khac.mp4', mp4('c'));
    expect(inFolder.map((a) => [a.kind, a.folderId])).toEqual([
      ['video', folder],
      ['video', folder],
    ]);
    expect(photo.kind).toBe('image');
    expect(elsewhere.folderId).toBeNull();

    // The frame lists the videos of the open folder, and only those.
    const listed = (
      await http.get(`${C}/assets?kind=video&limit=200`).set(as()).expect(200)
    ).body as { id: string; folderId: string | null }[];
    expect(
      listed
        .filter((v) => v.folderId === folder)
        .map((v) => v.id)
        .sort(),
    ).toEqual(inFolder.map((a) => a.id).sort());

    // Each video just uploaded is sent to be split, one job each, waiting for a worker.
    for (const a of inFolder) {
      const r = await http.post(`${C}/assets/${a.id}/analyze`).set(as()).send({}).expect(202);
      expect(r.body).toMatchObject({ status: 'queued', scenes: null });
    }
    const jobs = await db`
      SELECT input->>'assetId' AS asset FROM infra.worker_jobs
      WHERE tenant_id = ${tenantId} AND kind = 'media.analyze'`;
    expect(jobs.map((j) => j.asset).sort()).toEqual(inFolder.map((a) => a.id).sort());
    for (const a of inFolder) {
      const got = (await http.get(`${C}/assets/${a.id}/analyze`).set(as()).expect(200)).body;
      expect(got.analysis).toMatchObject({ status: 'queued' });
    }
  });
});
