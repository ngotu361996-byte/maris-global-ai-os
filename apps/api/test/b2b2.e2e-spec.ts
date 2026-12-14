import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import postgres from 'postgres';
import Redis from 'ioredis';
import { admin, APP_URL, REDIS_URL, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner-b2b2@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ MARIS',
  tenantName: 'MARIS LURE',
};
const PASS = 'mat-khau-dai-lý-12345';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
type Row = Record<string, any>;

const freshLimits = async () => {
  const redis = new Redis(REDIS_URL);
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
  await redis.quit();
};

const registration = (portalKey: string, n: string) => ({
  portalKey,
  company: {
    legalName: `Công ty Câu Cá ${n}`,
    country: 'VN',
    taxId: `03999999${n}`,
    entityType: 'dealer',
  },
  firstLocation: { name: `Cửa hàng ${n}`, country: 'VN' },
  owner: { displayName: `Chủ đại lý ${n}`, email: `b2-dealer${n}@example.com`, password: PASS },
});

describe('B2B Sprint B2 (e2e): partner papers, invitations and dealer tiers', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let token: string;
  let tenantId: string;
  let companyA: string;
  let companyB: string;
  let ownerA: string;
  let ownerB: string;
  let docA: string;
  let docB: string;
  let buyer: string;
  let buyerId: string;
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const partner = (t: string, company: string) => ({
    Authorization: `Bearer ${t}`,
    'X-Partner-Company-Id': company,
  });
  const login = async (email: string, password = PASS) =>
    (await http.post('/api/v1/auth/login').send({ email, password }).expect(200)).body
      .token as string;
  const upload = (t: string, company: string, kind: string, name: string, data: Buffer) =>
    http
      .post('/api/v1/partner/documents')
      .set(partner(t, company))
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent(name))
      .set('X-Document-Kind', kind)
      .send(data);
  const detail = async (id: string) =>
    (await http.get(`/api/v1/b2b/companies/${id}`).set(as()).expect(200)).body as Row;
  const audit = async (action: string) => {
    const sql = admin();
    const rows =
      await sql`SELECT metadata FROM security.audit_logs WHERE action = ${action} ORDER BY created_at`;
    await sql.end();
    return rows;
  };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp({ B2B_ENABLED: 'true' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body
      .memberships[0].tenantId;
    const portalKey = (
      await http.put('/api/v1/b2b/portal').set(as()).send({ registrationOpen: true }).expect(200)
    ).body.portalKey;
    await freshLimits();
    companyA = (
      await http.post('/api/v1/partner/register').send(registration(portalKey, '01')).expect(201)
    ).body.companyId;
    companyB = (
      await http.post('/api/v1/partner/register').send(registration(portalKey, '02')).expect(201)
    ).body.companyId;
    ownerA = await login('b2-dealer01@example.com');
    ownerB = await login('b2-dealer02@example.com');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('partner papers (M05)', () => {
    it('lets the Owner send a PDF and an image, and staff see them on the company', async () => {
      const pdf = await upload(
        ownerA,
        companyA,
        'business_license',
        'Giấy phép KD.pdf',
        PDF,
      ).expect(201);
      expect(pdf.body).toMatchObject({
        kind: 'business_license',
        name: 'Giấy phép KD.pdf',
        mime: 'application/pdf',
        sizeBytes: PDF.length,
        uploadedByName: 'Chủ đại lý 01',
      });
      docA = pdf.body.id;
      await upload(ownerA, companyA, 'tax_id', 'mst.png', PNG).expect(201);
      docB = (await upload(ownerB, companyB, 'tax_id', 'mst-b.pdf', PDF).expect(201)).body.id;

      const d = await detail(companyA);
      expect(d.documents.map((x: Row) => x.kind).sort()).toEqual(['business_license', 'tax_id']);
      const mine = (
        await http.get('/api/v1/partner/company').set(partner(ownerA, companyA)).expect(200)
      ).body;
      expect(mine.documents).toHaveLength(2);
      expect(mine.canUpload).toBe(true);
      expect(JSON.stringify(mine)).not.toContain('storage');
      // Company B sees only its own paper.
      const b = (
        await http.get('/api/v1/partner/company').set(partner(ownerB, companyB)).expect(200)
      ).body;
      expect(b.documents.map((x: Row) => x.id)).toEqual([docB]);
      expect((await audit('b2b.document_uploaded')).length).toBe(3);
    });

    it('serves a paper to staff only as a download, and audits the reading', async () => {
      const res = await http
        .get(`/api/v1/b2b/companies/${companyA}/documents/${docA}`)
        .set(as())
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-disposition']).toMatch(/^attachment;/);
      expect(res.headers['content-security-policy']).toContain('sandbox');
      expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
      // Another company's paper under this company: not found.
      await http.get(`/api/v1/b2b/companies/${companyA}/documents/${docB}`).set(as()).expect(404);
      expect((await audit('b2b.document_viewed')).length).toBe(1);
    });

    it('refuses other file types, a missing kind and too large a file', async () => {
      const html = await upload(
        ownerA,
        companyA,
        'other',
        'x.html',
        Buffer.from('<html><script>1</script></html>'),
      ).expect(415);
      expect(html.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
      const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]);
      await upload(ownerA, companyA, 'other', 'a.docx', docx).expect(415);
      const kind = await upload(ownerA, companyA, 'passport', 'a.pdf', PDF).expect(400);
      expect(kind.body.error.code).toBe('VALIDATION_FAILED');
      const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
      await upload(ownerA, companyA, 'other', 'big.pdf', big).expect(413);
    });

    it('ties a verification to one of the company papers only', async () => {
      const v = await http
        .post(`/api/v1/b2b/companies/${companyA}/verifications`)
        .set(as())
        .send({ kind: 'business_license', result: 'passed', documentId: docA })
        .expect(201);
      expect(v.body.verifications[0]).toMatchObject({ kind: 'business_license', documentId: docA });
      const wrong = await http
        .post(`/api/v1/b2b/companies/${companyA}/verifications`)
        .set(as())
        .send({ kind: 'tax_id', result: 'passed', documentId: docB })
        .expect(404);
      expect(wrong.body.error.code).toBe('B2B_DOCUMENT_NOT_FOUND');
    });

    it('keeps papers append-only in the database', async () => {
      const sql = admin();
      await expect(sql`UPDATE b2b.documents SET name = 'x' WHERE id = ${docA}`).rejects.toThrow(
        /append-only/,
      );
      await expect(sql`DELETE FROM b2b.documents WHERE id = ${docA}`).rejects.toThrow(
        /append-only/,
      );
      await sql.end();
    });
  });

  describe('approving company A', () => {
    it('approves A with its papers checked; B stays new', async () => {
      let d = await detail(companyA);
      d = (
        await http
          .post(`/api/v1/b2b/companies/${companyA}/review`)
          .set(as())
          .send({ version: d.version })
          .expect(200)
      ).body;
      await http
        .post(`/api/v1/b2b/companies/${companyA}/verifications`)
        .set(as())
        .send({ kind: 'tax_id', result: 'passed' })
        .expect(201);
      d = await detail(companyA);
      d = (
        await http
          .post(`/api/v1/b2b/companies/${companyA}/decision`)
          .set(as())
          .send({ action: 'approve', version: d.version })
          .expect(200)
      ).body;
      expect(d.status).toBe('approved');
    });
  });

  describe('partner invitations (M03)', () => {
    let inviteToken: string;

    it('lets only the Owner of an approved company invite', async () => {
      const notApproved = await http
        .post('/api/v1/partner/invites')
        .set(partner(ownerB, companyB))
        .send({ email: 'someone@example.com', role: 'buyer' })
        .expect(409);
      expect(notApproved.body.error.code).toBe('B2B_NOT_APPROVED');
      const owner = await http
        .post('/api/v1/partner/invites')
        .set(partner(ownerA, companyA))
        .send({ email: 'Buyer.A@Example.com', role: 'buyer' })
        .expect(201);
      expect(owner.body).toMatchObject({
        email: 'buyer.a@example.com',
        role: 'buyer',
        status: 'pending',
      });
      expect(owner.body.token.length).toBeGreaterThanOrEqual(20);
      inviteToken = owner.body.token;
      const second = await http
        .post('/api/v1/partner/invites')
        .set(partner(ownerA, companyA))
        .send({ email: 'x@example.com', role: 'owner' })
        .expect(400);
      expect(second.body.error.code).toBe('VALIDATION_FAILED');
      const malformed = await http
        .post('/api/v1/partner/invites')
        .set(partner(ownerA, companyA))
        .set('Content-Type', 'application/json')
        .send('[1,2,3]')
        .expect(400);
      expect(Object.keys(malformed.body)).toEqual(['error']);
      expect(malformed.body.error.code).toBe('VALIDATION_FAILED');
      const sql = admin();
      const [row] =
        await sql`SELECT token_hash FROM b2b.company_invites WHERE email = 'buyer.a@example.com'`;
      await sql.end();
      expect(Buffer.from(row!.token_hash).toString('utf8')).not.toContain(inviteToken);
    });

    it('shows what the invitation is for, then creates the account on accepting', async () => {
      await freshLimits();
      const p = await http
        .post('/api/v1/partner/invites/preview')
        .send({ token: inviteToken })
        .expect(200);
      expect(p.body).toEqual({
        companyName: 'Công ty Câu Cá 01',
        email: 'buyer.a@example.com',
        role: 'buyer',
        hasAccount: false,
      });
      const weak = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: inviteToken, displayName: 'Người mua A', password: 'ngan' })
        .expect(400);
      expect(weak.body.error.code).toBe('VALIDATION_FAILED');
      const ok = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: inviteToken, displayName: 'Người mua A', password: PASS })
        .expect(200);
      buyer = ok.body.token;
      expect(buyer).toBeTruthy();
      const used = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: inviteToken, displayName: 'X', password: PASS })
        .expect(410);
      expect(used.body.error.code).toBe('INVITATION_USED');
      const mine = (
        await http
          .get('/api/v1/partner/memberships')
          .set('Authorization', `Bearer ${buyer}`)
          .expect(200)
      ).body;
      expect(mine).toEqual([expect.objectContaining({ companyId: companyA, role: 'buyer' })]);
      buyerId = (
        await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${buyer}`).expect(200)
      ).body.id;
      const added = await audit('b2b.member_added');
      expect(added).toEqual([
        expect.objectContaining({
          metadata: expect.objectContaining({ role: 'buyer', via: 'invite' }),
        }),
      ]);
    });

    it('keeps invitations and papers to the right roles', async () => {
      const c = (
        await http.get('/api/v1/partner/company').set(partner(buyer, companyA)).expect(200)
      ).body;
      expect(c.role).toBe('buyer');
      expect(c.invites).toBeNull();
      expect(c.members).toBeNull();
      expect(c.canUpload).toBe(false);
      const inv = await http
        .post('/api/v1/partner/invites')
        .set(partner(buyer, companyA))
        .send({ email: 'y@example.com', role: 'viewer' })
        .expect(403);
      expect(inv.body.error.code).toBe('B2B_OWNER_ONLY');
      const up = await upload(buyer, companyA, 'other', 'a.pdf', PDF).expect(403);
      expect(up.body.error.code).toBe('B2B_UPLOAD_ROLE');
      // The buyer of A is nobody in company B.
      const other = await http
        .get('/api/v1/partner/company')
        .set(partner(buyer, companyB))
        .expect(403);
      expect(other.body.error.code).toBe('B2B_NOT_PARTNER');
      const owner = (
        await http.get('/api/v1/partner/company').set(partner(ownerA, companyA)).expect(200)
      ).body;
      expect(owner.invites).toEqual([
        expect.objectContaining({ email: 'buyer.a@example.com', status: 'accepted' }),
      ]);
      expect(owner.members.map((m: Row) => m.role).sort()).toEqual(['buyer', 'owner']);
    });

    it('asks an existing account to sign in first, then adds it', async () => {
      const created = (
        await http
          .post('/api/v1/partner/invites')
          .set(partner(ownerA, companyA))
          .send({ email: 'b2-dealer02@example.com', role: 'finance' })
          .expect(201)
      ).body;
      await freshLimits();
      expect(
        (
          await http
            .post('/api/v1/partner/invites/preview')
            .send({ token: created.token })
            .expect(200)
        ).body.hasAccount,
      ).toBe(true);
      const anon = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: created.token, displayName: 'X', password: PASS })
        .expect(403);
      expect(anon.body.error.code).toBe('SIGN_IN_REQUIRED');
      const wrongPerson = await http
        .post('/api/v1/partner/invites/accept')
        .set('Authorization', `Bearer ${buyer}`)
        .send({ token: created.token })
        .expect(403);
      expect(wrongPerson.body.error.code).toBe('SIGN_IN_REQUIRED');
      await http
        .post('/api/v1/partner/invites/accept')
        .set('Authorization', `Bearer ${ownerB}`)
        .send({ token: created.token })
        .expect(200, { accepted: true });
      const mine = (
        await http
          .get('/api/v1/partner/memberships')
          .set('Authorization', `Bearer ${ownerB}`)
          .expect(200)
      ).body;
      expect(mine.map((m: Row) => [m.companyId, m.role]).sort()).toEqual(
        [
          [companyA, 'finance'],
          [companyB, 'owner'],
        ].sort(),
      );
    });

    it('revokes an open invitation and replaces an older one for the same e-mail', async () => {
      const first = (
        await http
          .post('/api/v1/partner/invites')
          .set(partner(ownerA, companyA))
          .send({ email: 'z@example.com', role: 'viewer' })
          .expect(201)
      ).body;
      const second = (
        await http
          .post('/api/v1/partner/invites')
          .set(partner(ownerA, companyA))
          .send({ email: 'z@example.com', role: 'marketing' })
          .expect(201)
      ).body;
      await freshLimits();
      await http.post('/api/v1/partner/invites/preview').send({ token: first.token }).expect(404);
      await http
        .post(`/api/v1/partner/invites/${second.id}/revoke`)
        .set(partner(ownerA, companyA))
        .expect(204);
      await http
        .post(`/api/v1/partner/invites/${second.id}/revoke`)
        .set(partner(ownerA, companyA))
        .expect(404);
      const gone = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: second.token, displayName: 'Z', password: PASS })
        .expect(404);
      expect(gone.body.error.code).toBe('INVITATION_INVALID');
      // Company B's owner cannot revoke company A's invitations, even knowing the id.
      const third = (
        await http
          .post('/api/v1/partner/invites')
          .set(partner(ownerA, companyA))
          .send({ email: 'w@example.com', role: 'viewer' })
          .expect(201)
      ).body;
      await http
        .post(`/api/v1/partner/invites/${third.id}/revoke`)
        .set(partner(ownerB, companyB))
        .expect(404);
    });

    it('refuses an expired invitation', async () => {
      const inv = (
        await http
          .post('/api/v1/partner/invites')
          .set(partner(ownerA, companyA))
          .send({ email: 'late@example.com', role: 'viewer' })
          .expect(201)
      ).body;
      const sql = admin();
      await sql`UPDATE b2b.company_invites SET expires_at = now() - interval '1 minute' WHERE id = ${inv.id}`;
      await sql.end();
      await freshLimits();
      const r = await http
        .post('/api/v1/partner/invites/accept')
        .send({ token: inv.token, displayName: 'L', password: PASS })
        .expect(410);
      expect(r.body.error.code).toBe('INVITATION_EXPIRED');
    });

    it('lets the Owner remove a colleague but never the Owner', async () => {
      const ownerAId = (
        await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${ownerA}`).expect(200)
      ).body.id;
      const locked = await http
        .post(`/api/v1/partner/members/${ownerAId}/remove`)
        .set(partner(ownerA, companyA))
        .expect(403);
      expect(locked.body.error.code).toBe('B2B_OWNER_LOCKED');
      await http
        .post(`/api/v1/partner/members/${buyerId}/remove`)
        .set(partner(buyer, companyA))
        .expect(403);
      await http
        .post(`/api/v1/partner/members/${buyerId}/remove`)
        .set(partner(ownerA, companyA))
        .expect(204);
      await http.get('/api/v1/partner/company').set(partner(buyer, companyA)).expect(403);
      const sql = admin();
      const [row] = await sql`SELECT status FROM b2b.company_users WHERE user_id = ${buyerId}`;
      await sql.end();
      expect(row!.status).toBe('removed');
    });
  });

  describe('dealer tiers (M07)', () => {
    let gold: string;

    it('adds the standard tiers once, and a custom one', async () => {
      const t = (await http.post('/api/v1/b2b/tiers/defaults').set(as()).expect(200)).body as Row[];
      expect(t.map((x) => x.key)).toEqual([
        'affiliate',
        'silver',
        'gold',
        'diamond',
        'distributor',
        'exclusive',
        'oem',
      ]);
      expect(
        (await http.post('/api/v1/b2b/tiers/defaults').set(as()).expect(200)).body,
      ).toHaveLength(7);
      expect((await audit('b2b.tiers_defaults_added')).length).toBe(1);
      gold = t.find((x) => x.key === 'gold')!.id;
      const custom = await http
        .post('/api/v1/b2b/tiers')
        .set(as())
        .send({
          key: 'us_pro',
          name: 'US Pro Dealer',
          rank: 25,
          rules: { currency: 'USD', minAnnualRevenue: 20000 },
        })
        .expect(201);
      expect(custom.body.find((x: Row) => x.key === 'us_pro')).toMatchObject({
        rules: { currency: 'USD', minAnnualRevenue: 20000 },
        companies: 0,
      });
      const dup = await http
        .post('/api/v1/b2b/tiers')
        .set(as())
        .send({ key: 'gold', name: 'X', rank: 1 })
        .expect(409);
      expect(dup.body.error.code).toBe('B2B_TIER_TAKEN');
      const badRules = await http
        .post('/api/v1/b2b/tiers')
        .set(as())
        .send({ key: 'bad', name: 'X', rank: 1, rules: { price: 1 } })
        .expect(400);
      expect(badRules.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('puts only an approved partner in a tier, and shows it in the portal', async () => {
      const b = await detail(companyB);
      const refused = await http
        .post(`/api/v1/b2b/companies/${companyB}/tier`)
        .set(as())
        .send({ tierId: gold, version: b.version })
        .expect(409);
      expect(refused.body.error.code).toBe('B2B_BAD_STATUS');
      const a = await detail(companyA);
      const set = (
        await http
          .post(`/api/v1/b2b/companies/${companyA}/tier`)
          .set(as())
          .send({ tierId: gold, version: a.version })
          .expect(200)
      ).body;
      expect(set).toMatchObject({ tierId: gold, tierName: 'Đại lý Vàng', version: a.version + 1 });
      const stale = await http
        .post(`/api/v1/b2b/companies/${companyA}/tier`)
        .set(as())
        .send({ tierId: null, version: a.version })
        .expect(409);
      expect(stale.body.error.code).toBe('B2B_CONFLICT');
      const portal = (
        await http.get('/api/v1/partner/company').set(partner(ownerA, companyA)).expect(200)
      ).body;
      expect(portal.tierName).toBe('Đại lý Vàng');
      const list = (await http.get('/api/v1/b2b/companies').set(as()).expect(200)).body as Row[];
      expect(list.find((c) => c.id === companyA)!.tierName).toBe('Đại lý Vàng');
      expect((await audit('b2b.company_tier_changed'))[0]!.metadata).toMatchObject({
        from: null,
        to: gold,
      });
    });

    it('archives a tier only when no partner is in it, and never assigns an archived tier', async () => {
      const inUse = await http
        .patch(`/api/v1/b2b/tiers/${gold}`)
        .set(as())
        .send({ archived: true })
        .expect(409);
      expect(inUse.body.error.code).toBe('B2B_TIER_IN_USE');
      const a = await detail(companyA);
      await http
        .post(`/api/v1/b2b/companies/${companyA}/tier`)
        .set(as())
        .send({ tierId: null, version: a.version })
        .expect(200);
      const t = (
        await http
          .patch(`/api/v1/b2b/tiers/${gold}`)
          .set(as())
          .send({ archived: true, name: 'Vàng (cũ)' })
          .expect(200)
      ).body as Row[];
      expect(t.find((x) => x.id === gold)).toMatchObject({ archived: true, name: 'Vàng (cũ)' });
      const a2 = await detail(companyA);
      const r = await http
        .post(`/api/v1/b2b/companies/${companyA}/tier`)
        .set(as())
        .send({ tierId: gold, version: a2.version })
        .expect(404);
      expect(r.body.error.code).toBe('B2B_TIER_NOT_FOUND');
    });

    it('needs b2b.approve to change a tier and b2b.manage to edit tiers', async () => {
      const sql = admin();
      await sql`DELETE FROM identity.role_permissions WHERE tenant_id = ${tenantId} AND permission_key IN ('b2b.approve', 'b2b.manage')
                AND role_id = (SELECT id FROM identity.roles WHERE tenant_id = ${tenantId} AND key = 'owner')`;
      await sql.end();
      const a = await detail(companyA);
      await http
        .post(`/api/v1/b2b/companies/${companyA}/tier`)
        .set(as())
        .send({ tierId: null, version: a.version })
        .expect(403);
      await http
        .post('/api/v1/b2b/tiers')
        .set(as())
        .send({ key: 'x_y', name: 'X', rank: 1 })
        .expect(403);
      await http.get('/api/v1/b2b/tiers').set(as()).expect(200);
    });
  });

  describe('isolation', () => {
    it('gives maris_partner no right on the new tables', async () => {
      const db = postgres(APP_URL, { max: 1, onnotice: () => {} });
      const denied: string[] = [];
      for (const t of ['b2b.documents', 'b2b.company_invites', 'b2b.tiers']) {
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
      // The portal views never show the storage key or the token.
      const cols = await db`SELECT table_name, column_name FROM information_schema.columns
                             WHERE table_schema = 'b2b_portal' AND table_name IN ('documents', 'invites')`;
      await db.end();
      expect(denied).toHaveLength(3);
      expect(cols.map((c) => c.column_name)).not.toEqual(expect.arrayContaining(['storage_key']));
      expect(cols.map((c) => c.column_name)).not.toEqual(expect.arrayContaining(['token_hash']));
    });
  });
});
