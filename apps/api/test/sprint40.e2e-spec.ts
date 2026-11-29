import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { admin, resetDatabase, startApp } from './helpers';

const OWNER = { email: 'owner40@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Maris' };
type Row = Record<string, any>;
const DAY = 86_400_000;
const STORE = join(process.env.FILE_STORAGE_DIR ?? './data/uploads', 'updates');

const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const full = {
  changelog: 'Sửa lỗi và cải tiến.',
  migrationPlan: 'Không có migration.',
  rollbackPlan: 'Cài lại bản trước.',
  testReport: 'pnpm test: 458 đạt.',
  sbom: [{ name: 'zod', version: '4.1.12', license: 'MIT' }],
};

/**
 * Two MARIS processes on one database and one tenant: the Release Server (the system owner's
 * install) and a licensed install that trusts its key, runs server 1.0.0 and asks over HTTP.
 */
describe('Sprint 40 (e2e): Release Server and updates', () => {
  let issuerApp: INestApplication;
  let licensedApp: INestApplication;
  let vendor: ReturnType<typeof request>;
  let lic: ReturnType<typeof request>;
  let port: number;
  const db = admin();
  const keys = { MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'), VAULT_MASTER_KEY: randomBytes(32).toString('base64') };
  let token: string;
  let memberToken: string;
  let tenantId: string;
  let licenseId: string;
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const create = (body: Row) => vendor.post('/api/v1/updates/packages').set(as()).send({ channel: 'stable', ...body });
  const upload = (id: string, bytes: Buffer, name = 'goi.tar.gz') =>
    vendor.post(`/api/v1/updates/packages/${id}/file`).set(as()).set('Content-Type', 'application/octet-stream').set('X-File-Name', encodeURIComponent(name)).send(bytes);
  /** A complete package, published to everyone. */
  const ship = async (body: Row, bytes = randomBytes(2048), rollout: Row = { rolloutPercent: 100 }) => {
    const p = (await create({ ...full, ...body }).expect(201)).body as Row;
    await upload(p.id, bytes).expect(200);
    return (await vendor.post(`/api/v1/updates/packages/${p.id}/publish`).set(as()).send(rollout).expect(200)).body as Row;
  };

  beforeAll(async () => {
    await resetDatabase();
    port = await freePort();
    issuerApp = await startApp({ ...keys, PUBLIC_API_URL: `http://127.0.0.1:${port}` });
    await issuerApp.listen(port, '127.0.0.1');
    vendor = request(issuerApp.getHttpServer());
    token = (await vendor.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await vendor.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await vendor.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await vendor
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's40.admin@example.com', roleId: roles.find((r) => r.key === 'administrator')!.id })
      .expect(201);
    memberToken = (await vendor.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'admin' }).expect(200)).body.token;
    const publicKey = (await vendor.get('/api/v1/license/issuer').set(as()).expect(200)).body.publicKey as string;
    licensedApp = await startApp({ ...keys, MARIS_LICENSE_PUBLIC_KEYS: publicKey, MARIS_VERSION: '1.0.0' });
    lic = request(licensedApp.getHttpServer());
  });

  afterAll(async () => {
    await licensedApp.close();
    await issuerApp.close();
    await db.end();
  });

  it('publishes only complete, signed packages from the system owner’s install', async () => {
    expect((await vendor.get('/api/v1/updates').set(as()).expect(200)).body).toMatchObject({ mode: 'unmanaged', installed: { 'server:server': expect.any(String) } });
    expect((await vendor.post('/api/v1/updates/check').set(as()).expect(400)).body.error.code).toBe('UPDATE_UNMANAGED');
    expect((await lic.get('/api/v1/updates/packages').set(as()).expect(403)).body.error.code).toBe('LICENSE_ISSUER_ONLY');
    // An administrator manages updates of an install but does not publish.
    await vendor.get('/api/v1/updates').set(as(memberToken)).expect(200);
    await vendor.get('/api/v1/updates/packages').set(as(memberToken)).expect(403);

    expect((await create({ component: 'plugin', version: '1.0.0' }).expect(400)).body.error.code).toBe('UPDATE_NAME_REQUIRED');
    expect((await create({ component: 'server' }).expect(400)).body.error.code).toBe('UPDATE_VERSION_REQUIRED');
    await create({ component: 'server', version: 'v1.1' }).expect(400);
    const draft = (await create({ component: 'server', version: '1.1.0' }).expect(201)).body as Row;
    expect(draft).toMatchObject({ status: 'draft', name: 'server', file: null, signature: null });
    expect(draft.blockers).toHaveLength(6);
    expect((await vendor.post(`/api/v1/updates/packages/${draft.id}/publish`).set(as()).send({ rolloutPercent: 100 }).expect(409)).body.error.code).toBe('UPDATE_BLOCKED');
    await vendor.delete(`/api/v1/updates/packages/${draft.id}`).set(as()).expect(204);

    const bytes = randomBytes(4096);
    const p = await ship({ component: 'server', version: '1.1.0' }, bytes, { rolloutPercent: 0 });
    expect(p).toMatchObject({ status: 'published', rolloutPercent: 0, file: { size: 4096, sha256: sha(bytes) }, blockers: [] });
    expect(p.manifest).toMatchObject({ format: 'maris-update/1', component: 'server', version: '1.1.0', sha256: sha(bytes), sbomCount: 1, publisher: tenantId });
    await vendor.delete(`/api/v1/updates/packages/${p.id}`).set(as()).expect(409);
    expect((await create({ component: 'server', version: '1.1.0' }).expect(409)).body.error.code).toBe('UPDATE_VERSION_EXISTS');
    const old = (await create({ ...full, component: 'server', version: '1.0.5' }).expect(201)).body as Row;
    await upload(old.id, randomBytes(10)).expect(200);
    expect((await vendor.post(`/api/v1/updates/packages/${old.id}/publish`).set(as()).send({ rolloutPercent: 100 }).expect(409)).body.error.code).toBe('UPDATE_VERSION_OLD');
    await vendor.delete(`/api/v1/updates/packages/${old.id}`).set(as()).expect(204);
  });

  it('offers a licensed install what its channel and the rollout give it, signed', async () => {
    expect((await lic.get('/api/v1/updates').set(as()).expect(200)).body).toMatchObject({ mode: 'none', feedUrl: null });
    const l = (
      await vendor
        .post('/api/v1/license/issued')
        .set(as())
        .send({ customer: 'Shop Đồ Câu', plan: 'business', expiresAt: new Date(Date.now() + 90 * DAY).toISOString(), installationId: tenantId, limits: { users: 5, devices: 5, aiUsdPerMonth: 10, storageGb: 5 }, modules: ['ai'] })
        .expect(201)
    ).body as Row;
    licenseId = l.id;
    await lic.post('/api/v1/license/activate').set(as()).send({ license: l.text }).expect(200);
    const s0 = (await lic.get('/api/v1/updates').set(as()).expect(200)).body as Row;
    expect(s0).toMatchObject({ mode: 'client', feedUrl: `http://127.0.0.1:${port}/api/v1/updates/feed`, channel: 'stable', installed: { 'server:server': '1.0.0' } });

    // 0 %: nobody yet. A canary install gets it first.
    expect((await lic.post('/api/v1/updates/check').set(as()).expect(200)).body).toMatchObject({ offers: [], lastCheck: { ok: true } });
    const server = ((await vendor.get('/api/v1/updates/packages').set(as()).expect(200)).body as Row[]).find((p) => p.version === '1.1.0')!;
    await vendor.post(`/api/v1/updates/packages/${server.id}/rollout`).set(as()).send({ rolloutPercent: 0, canary: [tenantId] }).expect(200);
    let s = (await lic.post('/api/v1/updates/check').set(as()).expect(200)).body as Row;
    expect(s.offers).toHaveLength(1);
    expect(s.offers[0]).toMatchObject({ verified: true, rollback: false, manifest: { version: '1.1.0' } });
    // Paused: nobody, canary included.
    await vendor.post(`/api/v1/updates/packages/${server.id}/rollout`).set(as()).send({ rolloutPercent: 100, canary: [tenantId], paused: true }).expect(200);
    expect((await lic.post('/api/v1/updates/check').set(as()).expect(200)).body.offers).toEqual([]);
    await vendor.post(`/api/v1/updates/packages/${server.id}/rollout`).set(as()).send({ rolloutPercent: 100 }).expect(200);

    // Beta takes beta and stable; DEMO only DEMO.
    await ship({ component: 'server', version: '1.2.0-beta.1', channel: 'beta' });
    expect((await lic.post('/api/v1/updates/check').set(as()).expect(200)).body.offers.map((o: Row) => o.manifest.version)).toEqual(['1.1.0']);
    await lic.put('/api/v1/updates/settings').set(as()).send({ channel: 'beta', autoDownload: false }).expect(200);
    expect((await lic.post('/api/v1/updates/check').set(as()).expect(200)).body.offers.map((o: Row) => o.manifest.version)).toEqual(['1.2.0-beta.1']);
    await lic.put('/api/v1/updates/settings').set(as()).send({ channel: 'demo', autoDownload: false }).expect(200);
    expect((await lic.post('/api/v1/updates/check').set(as()).expect(200)).body.offers).toEqual([]);
    await lic.put('/api/v1/updates/settings').set(as()).send({ channel: 'stable', autoDownload: false }).expect(200);
    s = (await lic.post('/api/v1/updates/check').set(as()).expect(200)).body as Row;
    expect(s.offers.map((o: Row) => o.manifest.version)).toEqual(['1.1.0']);

    // A changed list in the database is not believed: its signature no longer fits.
    await db`UPDATE updates.client SET feed = jsonb_set(feed, '{offers,0,manifest,version}', '"9.9.9"')`;
    expect((await lic.get('/api/v1/updates').set(as()).expect(200)).body.offers).toEqual([]);
    expect((await lic.post(`/api/v1/updates/offers/${server.id}/download`).set(as()).expect(404)).body.error.code).toBe('UPDATE_NOT_OFFERED');
    await lic.post('/api/v1/updates/check').set(as()).expect(200);

    // The Release Server sees the install.
    const inst = (await vendor.get('/api/v1/updates/installations').set(as()).expect(200)).body as Row[];
    expect(inst).toEqual([expect.objectContaining({ installationId: tenantId, customer: 'Shop Đồ Câu', channel: 'stable', versions: { 'server:server': '1.0.0' } })]);
    expect(((await vendor.get(`/api/v1/updates/packages/${server.id}`).set(as()).expect(200)).body as Row).offered).toBe(1);
  });

  it('keeps a download only when its signature and checksum match, and waits for running work', async () => {
    const s = (await lic.get('/api/v1/updates').set(as()).expect(200)).body as Row;
    const offer = s.offers[0];
    // The public download is only for an install the package was offered to.
    await vendor.get(`/api/v1/updates/download/${offer.manifest.id}`).query({ issuer: tenantId, licenseId, installationId: randomUUID() }).expect(403);
    const d = (await lic.post(`/api/v1/updates/offers/${offer.manifest.id}/download`).set(as()).expect(201)).body as Row;
    expect(d).toMatchObject({ status: 'verified', error: null, previousVersion: '1.0.0', rollback: false });
    const file = await lic.get(`/api/v1/updates/downloads/${d.id}/file`).set(as()).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(sha(file.body as Buffer)).toBe(offer.manifest.sha256);

    // Running work holds the update back.
    const [owner] = await db`SELECT id FROM identity.users WHERE email = ${OWNER.email}`;
    await db`INSERT INTO ai.tasks (id, tenant_id, created_by, title, goal, scope, success_criteria, permissions, budget_usd, status)
             VALUES (${randomUUID()}, ${tenantId}, ${owner!.id}, 'x', 'x', 'x', 'x', '{}', 1, 'running')`;
    const busy = (await lic.post(`/api/v1/updates/downloads/${d.id}/ready`).set(as()).expect(409)).body;
    expect(busy.error).toMatchObject({ code: 'UPDATE_BUSY', details: { aiTasks: 1, workflowRuns: 0, workerJobs: 0, devTasks: 0 } });
    await db`UPDATE ai.tasks SET status = 'completed'`;
    expect((await lic.post(`/api/v1/updates/downloads/${d.id}/ready`).set(as()).expect(200)).body).toMatchObject({ status: 'ready', readyByName: 'Chủ hệ thống' });
    expect((await lic.post(`/api/v1/updates/downloads/${d.id}/installed`).set(as()).expect(400)).body.error.code).toBe('UPDATE_SERVER_AUTO');

    // A file changed on the Release Server after signing is refused by the install.
    const desktop = await ship({ component: 'desktop', version: '1.0.0' });
    const [k] = await db`SELECT storage_key FROM updates.packages WHERE id = ${desktop.id}`;
    writeFileSync(join(STORE, k!.storage_key as string), randomBytes(2048));
    await lic.post('/api/v1/updates/check').set(as()).expect(200);
    const bad = (await lic.post(`/api/v1/updates/offers/${desktop.id}/download`).set(as()).expect(201)).body as Row;
    expect(bad).toMatchObject({ status: 'failed' });
    expect(bad.error).toMatch(/Checksum không khớp/);
    await lic.get(`/api/v1/updates/downloads/${bad.id}/file`).set(as()).expect(404);
  });

  it('rolls an install back when a version it runs is withdrawn', async () => {
    await ship({ component: 'worker', version: '2.0.0' });
    await ship({ component: 'worker', version: '2.1.0', compatibility: { minServerVersion: '1.0.0', fromVersion: null, notes: '' } });
    // Needs a newer server than the install runs: not offered.
    await ship({ component: 'skill', name: 'viet-bai', version: '1.0.0', compatibility: { minServerVersion: '1.5.0', fromVersion: null, notes: '' } });
    await db`UPDATE updates.client SET auto_download = true`;
    let s = (await lic.post('/api/v1/updates/check').set(as()).expect(200)).body as Row;
    expect(s.offers.map((o: Row) => `${o.manifest.component}:${o.manifest.version}`).sort()).toEqual(['desktop:1.0.0', 'server:1.1.0', 'worker:2.1.0']);
    // Automatic download: the new worker package arrives verified, nothing is installed.
    const w = s.downloads.find((d: Row) => d.manifest.component === 'worker');
    expect(w).toMatchObject({ status: 'verified', previousVersion: null });
    await lic.post(`/api/v1/updates/downloads/${w.id}/ready`).set(as()).expect(200);
    await lic.post(`/api/v1/updates/downloads/${w.id}/installed`).set(as()).expect(200);
    s = (await lic.get('/api/v1/updates').set(as()).expect(200)).body as Row;
    expect(s.installed).toMatchObject({ 'server:server': '1.0.0', 'worker:worker': '2.1.0' });

    const w21 = ((await vendor.get('/api/v1/updates/packages').set(as()).expect(200)).body as Row[]).find((p) => p.component === 'worker' && p.version === '2.1.0')!;
    await vendor.post(`/api/v1/updates/packages/${w21.id}/withdraw`).set(as()).send({ reason: '' }).expect(400);
    expect((await vendor.post(`/api/v1/updates/packages/${w21.id}/withdraw`).set(as()).send({ reason: 'Lỗi kết nối GPU' }).expect(200)).body).toMatchObject({ status: 'withdrawn', withdrawReason: 'Lỗi kết nối GPU' });
    s = (await lic.post('/api/v1/updates/check').set(as()).expect(200)).body as Row;
    const back = s.offers.find((o: Row) => o.manifest.component === 'worker');
    expect(back).toMatchObject({ rollback: true, manifest: { version: '2.0.0' } });
    const rb = s.downloads.find((d: Row) => d.manifest.version === '2.0.0');
    expect(rb).toMatchObject({ status: 'verified', rollback: true, previousVersion: '2.1.0' });

    // Once the license is revoked the Release Server answers nothing more.
    await vendor.post(`/api/v1/license/issued/${licenseId}/revoke`).set(as()).send({ reason: 'Ngừng hợp đồng' }).expect(200);
    const r = await vendor.post('/api/v1/updates/feed').send({ licenseId, issuer: tenantId, installationId: tenantId, channel: 'stable', installed: {} }).expect(403);
    expect(r.body.error.code).toBe('UPDATE_LICENSE_REVOKED');
    s = (await lic.post('/api/v1/updates/check').set(as()).expect(200)).body as Row;
    expect(s.lastCheck).toMatchObject({ ok: false, message: 'Bản quyền đã bị thu hồi' });

    const audit = (await db`SELECT action FROM security.audit_logs WHERE action LIKE 'updates.%' ORDER BY seq`).map((x) => x.action);
    expect(audit.filter((a) => a === 'updates.published')).toHaveLength(6);
    expect(audit).toEqual(
      expect.arrayContaining(['updates.package_created', 'updates.file_uploaded', 'updates.package_deleted', 'updates.rollout_changed', 'updates.settings_changed', 'updates.downloaded', 'updates.download_failed', 'updates.ready', 'updates.installed', 'updates.withdrawn']),
    );
  });
});
