import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { coversFromTextAreas, textAreasResultSchema, textsFromTextAreas } from '@maris/contracts';
import { admin, resetDatabase, startApp } from './helpers';

/**
 * Sprint 97 (Media AI): the search for old text also reads it. The worker drops places the reading
 * AI found no letters in, and says what it read in each area it keeps; the content screens show
 * that next to the areas. A worker from before reads nothing, and its areas are taken as before.
 */
const OWNER = {
  email: 'owner97@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ kênh',
  tenantName: 'Công ty Đọc chữ',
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
const SALE = { x: 4, y: 4, w: 34, h: 4, share: 1, color: '#505050', text: 'SALE 50%', sure: 0.99 };
const LINE = { x: 6, y: 72, w: 86, h: 5, share: 0.7, text: ' Chu y nhin, chiec phao ', sure: 0.98 };

describe('Sprint 97: what the search read', () => {
  it('goes with each area, in the order of the areas', () => {
    const found = textAreasResultSchema.parse({
      frames: 12,
      areas: [
        SALE,
        { x: 50, y: 50, w: 0.5, h: 5, share: 0.3, text: 'x' },
        LINE,
        { x: 1, y: 90, w: 9, h: 4, share: 0.3 },
      ],
    });
    // An area too small to cover is left out of both lists, so they stay side by side.
    expect(coversFromTextAreas(found)).toHaveLength(3);
    expect(textsFromTextAreas(found)).toEqual(['SALE 50%', 'Chu y nhin, chiec phao', '']);
  });

  it('is checked', () => {
    expect(
      textAreasResultSchema.safeParse({ frames: 1, areas: [{ ...SALE, sure: 2 }] }).success,
    ).toBe(false);
    expect(
      textAreasResultSchema.safeParse({ frames: 1, areas: [{ ...SALE, text: 'x'.repeat(201) }] })
        .success,
    ).toBe(false);
  });
});

describe('Sprint 97 (e2e): the screens get what was read', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token = '';
  let tenantId = '';
  let video = '';
  let key = '';
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const C = '/api/v1/content';
  const CAPS = ['diagnostics', 'media.find_text'];

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    video = (
      await http
        .post(`${C}/assets/upload?rightsStatus=owned&title=Video có chữ`)
        .set(as())
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Name', encodeURIComponent('chu.mp4'))
        .send(mp4('a'))
    ).body.id;
    const c = (
      await http
        .post('/api/v1/devices')
        .set(as())
        .send({ name: 'AI-01', kind: 'media_worker' })
        .expect(201)
    ).body;
    key = (
      await http
        .post('/api/v1/agent/pair')
        .send({ pairing: c.pairing, info: { hostname: 'AI-01' } })
        .expect(200)
    ).body.token;
    await http
      .post('/api/v1/agent/heartbeat')
      .set({ 'X-Maris-Device': key })
      .send(beat(CAPS))
      .expect(200);
  }, 30_000);

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  const search = async (result: object) => {
    const s = (await http.post(`${C}/assets/${video}/find-text`).set(as()).send({}).expect(202))
      .body;
    expect(s.texts).toBeNull();
    const job = (
      await http
        .post('/api/v1/agent/jobs/claim')
        .set({ 'X-Maris-Device': key })
        .send({ capabilities: CAPS })
        .expect(200)
    ).body.job;
    expect(job.id).toBe(s.id);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set({ 'X-Maris-Device': key })
      .send({ status: 'completed', result })
      .expect(200);
    return (await http.get(`${C}/assets/${video}/find-text`).set(as()).expect(200)).body.search;
  };

  it('shows the text read in each area', async () => {
    const done = await search({ frames: 12, areas: [SALE, LINE] });
    expect(done.covers).toHaveLength(2);
    expect(done.texts).toEqual(['SALE 50%', 'Chu y nhin, chiec phao']);
  });

  it('reads nothing from a worker from before, and keeps its areas', async () => {
    const done = await search({ frames: 12, areas: [{ x: 4, y: 4, w: 34, h: 4, share: 1 }] });
    expect(done.covers).toHaveLength(1);
    expect(done.texts).toEqual(['']);
  });
});
