import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { admin, resetDatabase, startApp } from './helpers';
import { VIDEO_COVERS_MAX } from '@maris/contracts';

/**
 * Sprint 54 (Media AI): a video job hides areas of the source picture (old subtitles printed in the
 * video, a watermark). Each area is in percent of the frame and is blurred or filled with a colour;
 * MARIS checks the areas and hands them to the worker with the job.
 */
const OWNER = {
  email: 'owner54@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Che chữ',
};
const mp4 = (tag: string) =>
  Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d', 'hex'), Buffer.from(tag)]);
const beat = (capabilities: string[]) => ({
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities,
});

describe('Sprint 54 (e2e): a video job covers areas of the source picture', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let key = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const agent = (k: string) => ({ 'X-Maris-Device': k });
  const C = '/api/v1/content';
  const V = () => `${C}/assets/${video}/process-video`;
  const band = { x: 0, y: 78, w: 100, h: 16 };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video có chữ cũ`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('cu.mp4'))
        .send(mp4('a'))
        .expect(201)
    ).body.id;
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'VIDEO-01', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'VIDEO-01' } })
        .expect(200)
    ).body.token;
    await http
      .post('/api/v1/agent/heartbeat')
      .set(agent(key))
      .send(beat(['diagnostics', 'media.video', 'media.video.subtitles', 'media.video.covers']))
      .expect(200);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('refuses an area outside the frame, an unknown way to cover, and too many areas', async () => {
    const bad = async (covers: unknown) => {
      const r = await http.post(V()).set(as()).send({ presets: ['story'], covers }).expect(400);
      expect(r.body.error.code).toBe('VALIDATION_FAILED');
    };
    await bad([{ x: 60, y: 0, w: 50, h: 10 }]);
    await bad([{ x: 0, y: 95, w: 100, h: 10 }]);
    await bad([{ ...band, w: 0 }]);
    await bad([{ ...band, mode: 'paint' }]);
    await bad([{ ...band, mode: 'color', color: 'red' }]);
    await bad([{ ...band, note: 'x' }]);
    // Twelve at most since Sprint 111 (four before).
    await bad(Array.from({ length: VIDEO_COVERS_MAX + 1 }, () => band));
    const [n] = await db`SELECT count(*)::int AS n FROM infra.worker_jobs`;
    expect(n!.n).toBe(0);
  });

  it('hands the areas to the worker with the job, blurred unless a colour is asked', async () => {
    const job = (
      await http
        .post(V())
        .set(as())
        .send({
          presets: ['story'],
          covers: [band, { x: 5.5, y: 2, w: 20, h: 8, mode: 'color', color: '#FFFFFF' }],
        })
        .expect(202)
    ).body;
    const claimed = (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set(agent(key))
        .send({ capabilities: ['media.video', 'media.video.subtitles', 'media.video.covers'] })
        .expect(200)
    ).body.job;
    expect(claimed.id).toBe(job.id);
    expect(claimed.input.covers).toEqual([
      { ...band, mode: 'blur', color: '#000000' },
      { x: 5.5, y: 2, w: 20, h: 8, mode: 'color', color: '#FFFFFF' },
    ]);
    const [audit] = await db`
      SELECT metadata FROM security.audit_logs
      WHERE action = 'content.media.requested' AND tenant_id = ${tenantId}
      ORDER BY created_at DESC LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ jobId: job.id, covers: 2 });
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(key))
      .send({ status: 'failed', errorCode: 'MEDIA_FAILED', errorMessage: 'Thử nghiệm' })
      .expect(200);
  });

  it('covers nothing when no area is asked', async () => {
    const job = (await http.post(V()).set(as()).send({ presets: ['story'] }).expect(202)).body;
    const [row] = await db`SELECT input FROM infra.worker_jobs WHERE id = ${job.id}`;
    expect(row!.input.covers).toEqual([]);
  });
});
