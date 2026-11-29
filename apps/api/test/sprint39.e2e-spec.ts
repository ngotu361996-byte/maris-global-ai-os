import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { admin, resetDatabase, startApp } from './helpers';
import { FakeAi } from './fake-ai';

const OWNER = { email: 'owner39@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Maris' };
type Row = Record<string, any>;
const DAY = 86_400_000;

const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

/**
 * Two MARIS processes on one database and one tenant: the issuer (the system owner's install, no
 * trusted keys) and a licensed install that trusts the issuer's key. The licensed one checks in
 * with the issuer over HTTP.
 */
describe('Sprint 39 (e2e): License Engine', () => {
  let issuerApp: INestApplication;
  let licensedApp: INestApplication;
  let vendor: ReturnType<typeof request>;
  let lic: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  const keys = { MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'), VAULT_MASTER_KEY: randomBytes(32).toString('base64') };
  let token: string;
  let memberToken: string;
  let tenantId: string;
  let publicKey: string;
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const issue = (body: Row, t = token) =>
    vendor
      .post('/api/v1/license/issued')
      .set(as(t))
      .send({ plan: 'business', expiresAt: new Date(Date.now() + 30 * DAY).toISOString(), installationId: tenantId, ...body });

  beforeAll(async () => {
    await resetDatabase();
    await fake.start();
    const port = await freePort();
    issuerApp = await startApp({ ...keys, PUBLIC_API_URL: `http://127.0.0.1:${port}`, AI_ALLOW_PRIVATE_URLS: 'true' });
    await issuerApp.listen(port, '127.0.0.1');
    vendor = request(issuerApp.getHttpServer());
    token = (await vendor.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await vendor.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await vendor.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await vendor
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's39.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (await vendor.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;
    publicKey = (await vendor.get('/api/v1/license/issuer').set(as()).expect(200)).body.publicKey;
    licensedApp = await startApp({ ...keys, MARIS_LICENSE_PUBLIC_KEYS: ` ${publicKey}, not-a-key `, AI_ALLOW_PRIVATE_URLS: 'true' });
    lic = request(licensedApp.getHttpServer());
  });

  afterAll(async () => {
    await licensedApp.close();
    await issuerApp.close();
    await fake.stop();
    await db.end();
  });

  it("leaves the system owner's install unlimited, and only the owner issues", async () => {
    const s = (await vendor.get('/api/v1/license').set(as()).expect(200)).body as Row;
    expect(s).toMatchObject({ state: 'unmanaged', usable: true, installationId: tenantId, license: null, trustedKeys: [] });
    expect(s.limits).toEqual({ users: null, devices: null, aiUsdPerMonth: null, storageGb: null });
    expect(s.modules).toContain('dev');
    expect(s.usage).toMatchObject({ users: 2, devices: 0 });
    expect((await vendor.post('/api/v1/license/activate').set(as()).send({ license: 'MARIS-LICENSE-1.xxxxxxxxxxxxxxxxxxxx' }).expect(400)).body.error.code).toBe('LICENSE_UNMANAGED');
    await vendor.get('/api/v1/license/issued').set(as(memberToken)).expect(403);
    await issue({ customer: 'x', limits: { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 }, modules: ['ai'] }, memberToken).expect(403);
    const held = await db`SELECT DISTINCT r.key FROM identity.role_permissions p JOIN identity.roles r ON r.id = p.role_id WHERE p.permission_key = 'license.issue'`;
    expect(held.map((r) => r.key)).toEqual(['owner']);
    // The key is sealed; the public half is what installs trust.
    const [k] = await db`SELECT private_sealed, fingerprint FROM license.issuer_keys`;
    expect(String(k!.private_sealed)).not.toContain('PRIVATE KEY');
    expect((await lic.get('/api/v1/license').set(as()).expect(200)).body.trustedKeys).toEqual([k!.fingerprint]);
    // A licensed install does not issue licenses of its own.
    expect((await lic.get('/api/v1/license/issuer').set(as()).expect(403)).body.error.code).toBe('LICENSE_ISSUER_ONLY');
    expect((await lic.post('/api/v1/license/issued').set(as()).send({ customer: 'x', plan: 'starter', expiresAt: null, limits: { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 }, modules: ['ai'] }).expect(403)).body.error.code).toBe('LICENSE_ISSUER_ONLY');

    const bad = (await issue({ customer: 'x', expiresAt: new Date(Date.now() - DAY).toISOString(), limits: { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 }, modules: ['ai'] }).expect(400))
      .body;
    expect(bad.error.code).toBe('LICENSE_DATES');
    expect((await issue({ customer: 'x', limits: { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 }, modules: [] }).expect(400)).body.error.code).toBe('LICENSE_NO_MODULES');
  });

  it('locks an install without a license to its own management', async () => {
    const s = (await lic.get('/api/v1/license').set(as()).expect(200)).body as Row;
    expect(s).toMatchObject({ state: 'missing', usable: false, modules: [], limits: { users: 1, devices: 0, aiUsdPerMonth: 0, storageGb: 0 } });
    expect((await lic.get('/api/v1/devices').set(as()).expect(403)).body.error.code).toBe('LICENSE_MODULE');
    expect((await lic.get('/api/v1/ai/providers').set(as()).expect(403)).body.error.code).toBe('LICENSE_MODULE');
    await lic.get('/api/v1/tenants/current/members').set(as()).expect(200);
    // The same tenant on the unlicensed process is untouched.
    await vendor.get('/api/v1/devices').set(as()).expect(200);
    await lic.post('/api/v1/license/activate').set(as(memberToken)).send({ license: 'MARIS-LICENSE-1.xxxxxxxxxxxxxxxxxxxx' }).expect(403);
  });

  it('activates only a license signed by a trusted key, for this install', async () => {
    const other = (await issue({ customer: 'Shop khác', installationId: randomUUID(), limits: { users: 5, devices: 5, aiUsdPerMonth: 5, storageGb: 1 }, modules: ['ai'] }).expect(201))
      .body as Row;
    expect(other.text).toMatch(/^MARIS-LICENSE-1\./);
    const activate = (text: string) => lic.post('/api/v1/license/activate').set(as()).send({ license: text });
    expect((await activate('xin chào, đây là bản quyền giả').expect(400)).body.error.code).toBe('LICENSE_INVALID');
    expect((await activate(other.text).expect(400)).body.error.code).toBe('LICENSE_WRONG_INSTALLATION');
    // Changing what it grants breaks the signature.
    const doc = JSON.parse(Buffer.from(other.text.slice('MARIS-LICENSE-1.'.length), 'base64url').toString());
    doc.payload.installationId = tenantId;
    doc.payload.limits.users = 1000;
    expect((await activate(`MARIS-LICENSE-1.${Buffer.from(JSON.stringify(doc)).toString('base64url')}`).expect(400)).body.error.code).toBe('LICENSE_SIGNATURE');
    const audit = await db`SELECT count(*)::int AS n FROM security.audit_logs WHERE action = 'license.activated'`;
    expect(audit[0]!.n).toBe(0);
  });

  it('opens the licensed modules and holds the install to its limits', async () => {
    const l = (
      await issue({
        customer: 'Maris Fishing',
        limits: { users: 2, devices: 1, aiUsdPerMonth: 0, storageGb: 0.000002 },
        modules: ['ai', 'infra'],
        note: 'Gói thử',
      }).expect(201)
    ).body as Row;
    expect(l.payload).toMatchObject({ issuer: tenantId, issuerName: 'Maris', customer: 'Maris Fishing', checkUrl: expect.stringMatching(/\/api\/v1\/license\/check$/) });
    // Pasted with line breaks, as from an email.
    const s = (await lic.post('/api/v1/license/activate').set(as()).send({ license: l.text.replace(/(.{60})/g, '$1\n') }).expect(200)).body as Row;
    expect(s).toMatchObject({ state: 'active', usable: true, modules: ['ai', 'infra'], license: { id: l.id, customer: 'Maris Fishing', activatedByName: 'Chủ hệ thống' } });
    expect(s.daysLeft).toBeGreaterThanOrEqual(29);
    // It checked in with the issuer on activation.
    expect(s.lastCheck).toMatchObject({ ok: true, message: null });
    const issued = (await vendor.get('/api/v1/license/issued').set(as()).expect(200)).body as Row[];
    const mine = issued.find((x) => x.id === l.id)!;
    expect(mine.installations.map((i: Row) => i.id)).toEqual([tenantId]);
    expect(mine.lastUsage).toMatchObject({ users: 2, devices: 0 });

    await lic.get('/api/v1/ai/providers').set(as()).expect(200);
    await lic.get('/api/v1/devices').set(as()).expect(200);
    expect((await lic.get('/api/v1/crm/contacts').set(as()).expect(403)).body.error.code).toBe('LICENSE_MODULE');

    // Users: the owner and the member already fill the two places.
    const roles = (await lic.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await lic.post('/api/v1/tenants/current/invitations').set(as()).send({ email: 'third@example.com', roleId: roles.find((r) => r.key === 'member')!.id });
    expect(inv.status).toBe(402); // not PERMISSION_ESCALATION: the role's crm permissions are only switched off
    expect(inv.body.error.code).toBe('LICENSE_LIMIT');
    // Devices: one.
    await lic.post('/api/v1/devices').set(as()).send({ name: 'PC-01', kind: 'staff_pc' }).expect(201);
    expect((await lic.post('/api/v1/devices').set(as()).send({ name: 'PC-02', kind: 'staff_pc' }).expect(402)).body.error.code).toBe('LICENSE_LIMIT');
    // Storage: about 2 KB.
    const up = (size: number) =>
      lic
        .post('/api/v1/ai/files')
        .set({ ...as(), 'Content-Type': 'application/octet-stream', 'X-File-Name': 'ghi-chu.txt' })
        .send(Buffer.alloc(size, 'a'));
    await up(1000).expect(201);
    expect((await up(1500).expect(402)).body.error.code).toBe('LICENSE_LIMIT');
    // AI: 0 USD a month.
    const secretRef = (await lic.post('/api/v1/secrets').set(as()).send({ name: 'fake.api_key', value: 'sk-fake-key-39' }).expect(201)).body.reference;
    const provider = (
      await lic
        .post('/api/v1/ai/providers')
        .set(as())
        .send({ name: 'A', kind: 'openai', baseUrl: `${fake.baseUrl}/a`, secretRef, defaultModel: 'a-model', inputCostPerMtok: 1, outputCostPerMtok: 1 })
        .expect(201)
    ).body.id;
    const conv = (await lic.post('/api/v1/ai/conversations').set(as()).send({ providerId: provider }).expect(201)).body.id;
    const sent = await lic.post(`/api/v1/ai/conversations/${conv}/messages`).set(as()).send({ content: 'chào' }).buffer(true).parse((r, cb) => {
      let text = '';
      r.setEncoding('utf8');
      r.on('data', (c: string) => (text += c));
      r.on('end', () => cb(null, text));
    });
    expect(sent.status).toBe(402);
    expect(JSON.parse(sent.body as string).error.code).toBe('LICENSE_AI_LIMIT');
    // The issuer's own process is not limited by the license.
    await vendor.post('/api/v1/devices').set(as()).send({ name: 'PC-02', kind: 'staff_pc' }).expect(201);
  });

  it('learns of a revocation when it checks in, and stays revoked', async () => {
    const s0 = (await lic.get('/api/v1/license').set(as()).expect(200)).body as Row;
    await vendor.post(`/api/v1/license/issued/${s0.license.id}/revoke`).set(as()).send({ reason: '' }).expect(400);
    const r = (await vendor.post(`/api/v1/license/issued/${s0.license.id}/revoke`).set(as()).send({ reason: 'Chưa thanh toán' }).expect(200)).body as Row;
    expect(r).toMatchObject({ status: 'revoked', revokeReason: 'Chưa thanh toán' });
    await vendor.post(`/api/v1/license/issued/${s0.license.id}/revoke`).set(as()).send({ reason: 'x' }).expect(409);

    const s = (await lic.post('/api/v1/license/refresh').set(as()).expect(200)).body as Row;
    expect(s).toMatchObject({ state: 'revoked', usable: false, modules: [] });
    expect((await lic.get('/api/v1/ai/providers').set(as()).expect(403)).body.error.code).toBe('LICENSE_MODULE');
    // Activating it again does not clear the revocation.
    const text = (await db`SELECT text FROM license.activations WHERE status = 'active'`)[0]!.text as string;
    expect((await lic.post('/api/v1/license/activate').set(as()).send({ license: text }).expect(200)).body.state).toBe('revoked');
    // A forged answer is not believed: the check endpoint signs, so a wrong signature is ignored.
    const answer = (await vendor.post('/api/v1/license/check').send({ licenseId: s0.license.id, issuer: tenantId, installationId: tenantId, usage: { users: 1, devices: 1, aiUsdThisMonth: 0, storageGb: 0 } }).expect(200))
      .body as Row;
    expect(answer.answer).toMatchObject({ status: 'revoked', reason: 'Chưa thanh toán', installationId: tenantId });
    await vendor.post('/api/v1/license/check').send({ licenseId: randomUUID(), issuer: tenantId, installationId: tenantId, usage: { users: 1, devices: 1, aiUsdThisMonth: 0, storageGb: 0 } }).expect(404);

    // A new license brings the install back; removing it locks it again.
    const fresh = (await issue({ customer: 'Maris Fishing', limits: { users: 5, devices: 5, aiUsdPerMonth: null, storageGb: null }, modules: ['ai'], online: false }).expect(201)).body as Row;
    expect(fresh.payload.checkUrl).toBeNull();
    expect((await lic.post('/api/v1/license/activate').set(as()).send({ license: fresh.text }).expect(200)).body).toMatchObject({ state: 'active', lastCheck: null });
    expect((await lic.post('/api/v1/license/refresh').set(as()).expect(400)).body.error.code).toBe('LICENSE_OFFLINE');
    expect((await lic.delete('/api/v1/license').set(as()).expect(200)).body.state).toBe('missing');

    const audit = (await db`SELECT action FROM security.audit_logs WHERE action LIKE 'license.%' ORDER BY created_at`).map((x) => x.action);
    expect(audit).toEqual([
      'license.issued',
      'license.issued',
      'license.activated',
      'license.revoked',
      'license.revoked_by_issuer',
      'license.activated',
      'license.issued',
      'license.activated',
      'license.removed',
    ]);
  });
});
