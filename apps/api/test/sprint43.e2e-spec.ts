import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:net';
import { admin, resetDatabase, startApp } from './helpers';

const OWNER = { email: 'owner43@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Maris' };
type Row = Record<string, any>;
const DAY = 86_400_000;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const full = { changelog: 'Bản Desktop mới.', migrationPlan: 'Không có migration.', rollbackPlan: 'Cài lại bản trước.', testReport: 'Đạt.', sbom: [{ name: 'tauri', version: '2.0.0', license: 'MIT' }] };
const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

/**
 * MARIS Desktop Pro asks its own server for updates with its device key. Two processes as in
 * Sprint 40: the Release Server and a licensed install; the Desktop is a device of the latter.
 */
describe('Sprint 43 (e2e): Desktop Pro updates', () => {
  let issuerApp: INestApplication;
  let licensedApp: INestApplication;
  let vendor: ReturnType<typeof request>;
  let lic: ReturnType<typeof request>;
  const db = admin();
  const keys = { MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'), VAULT_MASTER_KEY: randomBytes(32).toString('base64') };
  let token: string;
  let tenantId: string;
  let publicKey: string;
  let deviceKey: string;
  const as = () => ({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': tenantId });
  const bytes = randomBytes(4096);

  beforeAll(async () => {
    await resetDatabase();
    const port = await freePort();
    issuerApp = await startApp({ ...keys, PUBLIC_API_URL: `http://127.0.0.1:${port}` });
    await issuerApp.listen(port, '127.0.0.1');
    vendor = request(issuerApp.getHttpServer());
    token = (await vendor.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await vendor.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    publicKey = (await vendor.get('/api/v1/license/issuer').set(as()).expect(200)).body.publicKey as string;
    licensedApp = await startApp({ ...keys, MARIS_LICENSE_PUBLIC_KEYS: publicKey, MARIS_VERSION: '1.0.0' });
    lic = request(licensedApp.getHttpServer());
    const l = (
      await vendor
        .post('/api/v1/license/issued')
        .set(as())
        .send({ customer: 'Shop Đồ Câu', plan: 'business', expiresAt: new Date(Date.now() + 90 * DAY).toISOString(), installationId: tenantId, limits: { users: 5, devices: 5, aiUsdPerMonth: 10, storageGb: 5 }, modules: ['ai', 'infra'] })
        .expect(201)
    ).body as Row;
    await lic.post('/api/v1/license/activate').set(as()).send({ license: l.text }).expect(200);
  });

  afterAll(async () => {
    await licensedApp.close();
    await issuerApp.close();
    await db.end();
  });

  it('tells anyone what it is and which issuer keys it trusts', async () => {
    expect((await lic.get('/api/v1/about').expect(200)).body).toEqual({ product: 'MARIS', version: '1.0.0', issuerKeys: [publicKey] });
    expect((await vendor.get('/api/v1/about').expect(200)).body).toMatchObject({ product: 'MARIS', issuerKeys: [] });
  });

  it('offers a paired Desktop the newest Desktop an administrator made ready, signed', async () => {
    const dev = (await lic.post('/api/v1/devices').set(as()).send({ name: 'MAY-QUAN-TRI', kind: 'admin_pc' }).expect(201)).body as Row;
    deviceKey = (await lic.post('/api/v1/agent/pair').send({ pairing: dev.pairing, info: { hostname: 'MAY-QUAN-TRI', agentVersion: 'desktop 1.0.0' } }).expect(200)).body.token;
    const D = { 'X-Maris-Device': deviceKey };
    await lic.get('/api/v1/agent/desktop/update').query({ version: '1.0.0' }).expect(401);
    await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: 'moi' }).expect(400);
    expect((await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: '1.0.0' }).expect(200)).body).toEqual({ offer: null });

    const p = (await vendor.post('/api/v1/updates/packages').set(as()).send({ ...full, channel: 'stable', component: 'desktop', version: '1.1.0' }).expect(201)).body as Row;
    await vendor.post(`/api/v1/updates/packages/${p.id}/file`).set(as()).set('Content-Type', 'application/octet-stream').set('X-File-Name', 'MARIS-Desktop-Setup-1.1.0.exe').send(bytes).expect(200);
    await vendor.post(`/api/v1/updates/packages/${p.id}/publish`).set(as()).send({ rolloutPercent: 100 }).expect(200);
    await lic.post('/api/v1/updates/check').set(as()).expect(200);
    const d = (await lic.post(`/api/v1/updates/offers/${p.id}/download`).set(as()).expect(201)).body as Row;
    expect(d.status).toBe('verified');
    // Downloaded but not made ready: not offered yet.
    expect((await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: '1.0.0' }).expect(200)).body).toEqual({ offer: null });
    await lic.post(`/api/v1/updates/downloads/${d.id}/ready`).set(as()).expect(200);

    const { offer } = (await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: '1.0.0' }).expect(200)).body as { offer: Row };
    expect(offer.downloadId).toBe(d.id);
    // The Desktop checks the exact signed text with the issuer key it pinned, then reads it.
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    expect(verify(null, Buffer.from(offer.manifest), key, Buffer.from(offer.signature, 'base64'))).toBe(true);
    expect(verify(null, Buffer.from(offer.manifest.replace('1.1.0', '9.9.9')), key, Buffer.from(offer.signature, 'base64'))).toBe(false);
    expect(JSON.parse(offer.manifest)).toMatchObject({ format: 'maris-update/1', component: 'desktop', version: '1.1.0', sha256: sha(bytes), fileName: 'MARIS-Desktop-Setup-1.1.0.exe' });
    // Already on that version, or newer: nothing.
    expect((await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: '1.1.0' }).expect(200)).body).toEqual({ offer: null });

    const file = await lic.get(`/api/v1/agent/desktop/update/${d.id}/file`).set(D).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(file.status).toBe(200);
    expect(file.headers['x-maris-sha256']).toBe(sha(bytes));
    expect(sha(file.body as Buffer)).toBe(sha(bytes));
    await lic.get(`/api/v1/agent/desktop/update/${d.id}/file`).expect(401);

    // A revoked device gets nothing.
    await lic.post(`/api/v1/devices/${dev.device.id}/revoke`).set(as()).expect(200);
    await lic.get('/api/v1/agent/desktop/update').set(D).query({ version: '1.0.0' }).expect(401);
  });
});
