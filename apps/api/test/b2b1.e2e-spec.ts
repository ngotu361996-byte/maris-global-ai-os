import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import postgres from 'postgres';
import Redis from 'ioredis';
import { uuidv7 } from '@maris/db';
import { hashPassword } from '../src/security/password';
import { admin, APP_URL, REDIS_URL, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner-b2b1@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ MARIS',
  tenantName: 'MARIS LURE',
};
const PASS = 'mat-khau-dai-lý-12345';
type Row = Record<string, any>;
/** Registration allows 5 a hour from one IP: each step starts from an empty window. */
const freshLimits = async () => {
  const redis = new Redis(REDIS_URL);
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
  await redis.quit();
};

const registration = (portalKey: string, n: string, extra: Row = {}) => ({
  portalKey,
  company: {
    legalName: `Công ty Câu Cá ${n}`,
    country: 'vn',
    taxId: `03123456${n}`,
    entityType: 'dealer',
    ...extra,
  },
  firstLocation: { name: `Cửa hàng ${n}`, country: 'VN', region: 'TP.HCM' },
  owner: { displayName: `Chủ đại lý ${n}`, email: `dealer${n}@example.com`, password: PASS },
});

describe('B2B Sprint B1 (e2e): partner registration, verification, approval, portal isolation', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let token: string;
  let tenantId: string;
  let portalKey: string;
  let companyA: string;
  let companyB: string;
  let dealerA: string;
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const partner = (t: string, company?: string) => ({
    Authorization: `Bearer ${t}`,
    ...(company ? { 'X-Partner-Company-Id': company } : {}),
  });
  const login = async (email: string, password = PASS) =>
    (await http.post('/api/v1/auth/login').send({ email, password }).expect(200)).body
      .token as string;

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp({ B2B_ENABLED: 'true' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('the registration link', () => {
    it('starts without a link, then opens one', async () => {
      expect((await http.get('/api/v1/b2b/portal').set(as()).expect(200)).body).toMatchObject({
        enabled: true,
        portalKey: null,
        registrationOpen: false,
      });
      const open = (
        await http.put('/api/v1/b2b/portal').set(as()).send({ registrationOpen: true }).expect(200)
      ).body;
      expect(open.portalKey).toMatch(/^[A-Za-z0-9_-]{24}$/);
      expect(open.registrationOpen).toBe(true);
      portalKey = open.portalKey;
    });

    it('refuses a wrong key and a closed link', async () => {
      await freshLimits();
      const wrong = await http
        .post('/api/v1/partner/register')
        .send(registration('x'.repeat(24), '00'))
        .expect(404);
      expect(wrong.body.error.code).toBe('B2B_PORTAL_CLOSED');
      await http.put('/api/v1/b2b/portal').set(as()).send({ registrationOpen: false }).expect(200);
      const closed = await http
        .post('/api/v1/partner/register')
        .send(registration(portalKey, '00'))
        .expect(404);
      expect(closed.body.error.code).toBe('B2B_PORTAL_CLOSED');
      await http.put('/api/v1/b2b/portal').set(as()).send({ registrationOpen: true }).expect(200);
    });
  });

  describe('registration (M04)', () => {
    it('registers two businesses, each with its Owner and first branch', async () => {
      await freshLimits();
      const a = (
        await http.post('/api/v1/partner/register').send(registration(portalKey, '01')).expect(201)
      ).body;
      expect(a).toMatchObject({ status: 'submitted', tenantName: 'MARIS LURE' });
      companyA = a.companyId;
      companyB = (
        await http
          .post('/api/v1/partner/register')
          .send(registration(portalKey, '02', { entityType: 'distributor' }))
          .expect(201)
      ).body.companyId;
      const d = (await http.get(`/api/v1/b2b/companies/${companyA}`).set(as()).expect(200)).body;
      expect(d).toMatchObject({
        country: 'VN',
        status: 'submitted',
        missingVerifications: ['business_license', 'tax_id'],
      });
      expect(d.locations).toEqual([
        expect.objectContaining({ name: 'Cửa hàng 01', isDefault: true }),
      ]);
      expect(d.members).toEqual([
        expect.objectContaining({ email: 'dealer01@example.com', role: 'owner' }),
      ]);
    });

    it('refuses an e-mail that already has an account and a tax id already registered', async () => {
      await freshLimits();
      const email = await http
        .post('/api/v1/partner/register')
        .send({
          ...registration(portalKey, '03'),
          owner: { displayName: 'X', email: OWNER.email, password: PASS },
        })
        .expect(409);
      expect(email.body.error.code).toBe('B2B_EMAIL_TAKEN');
      const tax = await http
        .post('/api/v1/partner/register')
        .send({ ...registration(portalKey, '04'), company: registration(portalKey, '01').company })
        .expect(409);
      expect(tax.body.error.code).toBe('B2B_TAX_TAKEN');
      // Nothing of the refused registrations was kept.
      const sql = admin();
      const [n] =
        await sql`SELECT count(*)::int AS n FROM identity.users WHERE email IN ('dealer04@example.com')`;
      await sql.end();
      expect(n!.n).toBe(0);
    });

    it('does not make the partner a member of the tenant', async () => {
      dealerA = await login('dealer01@example.com');
      const me = (
        await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${dealerA}`).expect(200)
      ).body;
      expect(me.memberships).toEqual([]);
      const staff = await http.get('/api/v1/b2b/companies').set(as(dealerA)).expect(403);
      expect(staff.body.error.code).toBe('NOT_A_MEMBER');
    });
  });

  describe('verification and approval (M05, M06)', () => {
    const version = async (id: string) =>
      (await http.get(`/api/v1/b2b/companies/${id}`).set(as()).expect(200)).body.version as number;

    it('approves only after review and with the required papers passed', async () => {
      const early = await http
        .post(`/api/v1/b2b/companies/${companyA}/decision`)
        .set(as())
        .send({ action: 'approve', version: await version(companyA) })
        .expect(409);
      expect(early.body.error.code).toBe('B2B_BAD_STATUS');
      await http
        .post(`/api/v1/b2b/companies/${companyA}/review`)
        .set(as())
        .send({ version: await version(companyA) })
        .expect(200);
      const missing = await http
        .post(`/api/v1/b2b/companies/${companyA}/decision`)
        .set(as())
        .send({ action: 'approve', version: await version(companyA) })
        .expect(422);
      expect(missing.body.error.code).toBe('B2B_VERIFICATION_MISSING');
      await http
        .post(`/api/v1/b2b/companies/${companyA}/verifications`)
        .set(as())
        .send({ kind: 'business_license', result: 'passed', note: 'GPKD bản gốc' })
        .expect(201);
      const d = (
        await http
          .post(`/api/v1/b2b/companies/${companyA}/verifications`)
          .set(as())
          .send({ kind: 'tax_id', result: 'passed' })
          .expect(201)
      ).body;
      expect(d.missingVerifications).toEqual([]);
      const stale = await http
        .post(`/api/v1/b2b/companies/${companyA}/decision`)
        .set(as())
        .send({ action: 'approve', version: 1 })
        .expect(409);
      expect(stale.body.error.code).toBe('B2B_CONFLICT');
      const ok = (
        await http
          .post(`/api/v1/b2b/companies/${companyA}/decision`)
          .set(as())
          .send({ action: 'approve', version: await version(companyA), note: 'Chào mừng' })
          .expect(200)
      ).body;
      expect(ok).toMatchObject({ status: 'approved', statusNote: 'Chào mừng' });
    });

    it('rejects, suspends and reinstates along the reviewed path, and audits each step', async () => {
      await http
        .post(`/api/v1/b2b/companies/${companyB}/decision`)
        .set(as())
        .send({ action: 'reject', version: await version(companyB), note: 'Thiếu giấy phép' })
        .expect(200);
      const late = await http
        .post(`/api/v1/b2b/companies/${companyB}/verifications`)
        .set(as())
        .send({ kind: 'tax_id', result: 'passed' })
        .expect(409);
      expect(late.body.error.code).toBe('B2B_COMPANY_CLOSED');
      await http
        .post(`/api/v1/b2b/companies/${companyA}/decision`)
        .set(as())
        .send({ action: 'suspend', version: await version(companyA) })
        .expect(200);
      await http
        .post(`/api/v1/b2b/companies/${companyA}/decision`)
        .set(as())
        .send({ action: 'reinstate', version: await version(companyA) })
        .expect(200);
      const list = (await http.get('/api/v1/b2b/companies?status=approved').set(as()).expect(200))
        .body as Row[];
      expect(list.map((c) => c.id)).toEqual([companyA]);
      const sql = admin();
      const actions = (
        await sql`SELECT action FROM security.audit_logs WHERE tenant_id = ${tenantId} AND action LIKE 'b2b.%' ORDER BY seq`
      ).map((r) => r.action);
      await sql.end();
      expect(actions).toEqual([
        'b2b.portal_updated',
        'b2b.portal_updated',
        'b2b.portal_updated',
        'b2b.company_registered',
        'b2b.company_registered',
        'b2b.company_review_started',
        'b2b.verification_added',
        'b2b.verification_added',
        'b2b.company_approved',
        'b2b.company_rejected',
        'b2b.company_suspended',
        'b2b.company_reinstated',
      ]);
    });

    it('keeps paper checks append-only', async () => {
      const sql = admin();
      await expect(sql`UPDATE b2b.verifications SET result = 'failed'`).rejects.toThrow(
        /append-only/,
      );
      await sql.end();
    });
  });

  describe('the portal (M63: isolation between partners)', () => {
    it('lists only the companies the person belongs to', async () => {
      const mine = (await http.get('/api/v1/partner/memberships').set(partner(dealerA)).expect(200))
        .body as Row[];
      expect(mine).toEqual([
        expect.objectContaining({
          companyId: companyA,
          role: 'owner',
          status: 'approved',
          tenantName: 'MARIS LURE',
        }),
      ]);
      // A staff member belongs to no partner.
      expect(
        (await http.get('/api/v1/partner/memberships').set(partner(token)).expect(200)).body,
      ).toEqual([]);
    });

    it("shows a partner its own company and refuses another partner's", async () => {
      const own = (
        await http.get('/api/v1/partner/company').set(partner(dealerA, companyA)).expect(200)
      ).body;
      expect(own).toMatchObject({ id: companyA, status: 'approved', role: 'owner' });
      expect(own.members).toEqual([expect.objectContaining({ email: 'dealer01@example.com' })]);
      const other = await http
        .get('/api/v1/partner/company')
        .set(partner(dealerA, companyB))
        .expect(403);
      expect(other.body.error.code).toBe('B2B_NOT_PARTNER');
      const none = await http.get('/api/v1/partner/company').set(partner(dealerA)).expect(403);
      expect(none.body.error.code).toBe('PARTNER_REQUIRED');
      // Staff are not partners either.
      await http.get('/api/v1/partner/company').set(partner(token, companyA)).expect(403);
    });

    it('shows the people of the company to its Owner only', async () => {
      const sql = admin();
      const viewerId = uuidv7();
      await sql`INSERT INTO identity.users (id, email, display_name, password_hash)
                VALUES (${viewerId}, 'viewer01@example.com', 'Nhân viên xem', ${await hashPassword(PASS)})`;
      await sql`INSERT INTO b2b.company_users (tenant_id, company_id, user_id, role) VALUES (${tenantId}, ${companyA}, ${viewerId}, 'viewer')`;
      await sql.end();
      const viewer = await login('viewer01@example.com');
      const seen = (
        await http.get('/api/v1/partner/company').set(partner(viewer, companyA)).expect(200)
      ).body;
      expect(seen).toMatchObject({ role: 'viewer', members: null });
    });

    it('gives the portal role no right on any table, and the API role no right on the portal views', async () => {
      const db = postgres(APP_URL, { max: 1, onnotice: () => {} });
      const denied: string[] = [];
      for (const t of [
        'b2b.companies',
        'b2b.company_users',
        'identity.users',
        'finance.unit_costs',
        'commerce.orders',
        'crm.contacts',
        'security.secrets',
      ]) {
        try {
          await db.begin(async (tx) => {
            await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
            await tx`SET LOCAL ROLE maris_partner`;
            await tx.unsafe(`SELECT 1 FROM ${t} LIMIT 1`);
          });
        } catch (e) {
          if ((e as { code?: string }).code === '42501') denied.push(t);
        }
      }
      let viewsDenied = false;
      try {
        await db`SELECT 1 FROM b2b_portal.company`;
      } catch (e) {
        viewsDenied = (e as { code?: string }).code === '42501';
      }
      await db.end();
      expect(denied).toHaveLength(7);
      expect(viewsDenied).toBe(true);
    });

    it("never shows a company in the portal views outside the person's own context", async () => {
      const db = postgres(APP_URL, { max: 1, onnotice: () => {} });
      const sql = admin();
      const [{ id: dealerAId }] =
        (await sql`SELECT id FROM identity.users WHERE email = 'dealer01@example.com'`) as unknown as [
          { id: string },
        ];
      await sql.end();
      const read = (company: string) =>
        db.begin(async (tx) => {
          await tx`SELECT set_config('app.user_id', ${dealerAId}, true), set_config('app.tenant_id', ${tenantId}, true),
                          set_config('app.partner_company_id', ${company}, true)`;
          await tx`SET LOCAL ROLE maris_partner`;
          return tx`SELECT id FROM b2b_portal.company`;
        });
      expect(await read(companyA)).toHaveLength(1);
      // The views do not check membership themselves (PartnerGuard does), but they never mix companies.
      const b = await read(companyB);
      expect(b.map((r) => r.id)).toEqual([companyB]);
      await db.end();
    });
  });
});

describe('B2B Sprint B1 (e2e): turned off', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 404 B2B_DISABLED and registers nobody', async () => {
    await freshLimits();
    const http = request(app.getHttpServer());
    const res = await http
      .post('/api/v1/partner/register')
      .send(registration('k'.repeat(24), '09'))
      .expect(404);
    expect(res.body.error.code).toBe('B2B_DISABLED');
  });
});
