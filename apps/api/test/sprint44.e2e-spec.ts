import type { INestApplication } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import Redis from 'ioredis';
import postgres from 'postgres';
import request from 'supertest';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP_URL, REDIS_URL, admin, resetDatabase, startApp } from './helpers';

/**
 * Security test (spec Part 38, 40): sweeps every route and every table instead of sampling, so a new
 * endpoint or table without the guards, permission or RLS fails here until it is reviewed.
 */
const OWNER = { email: 'owner44@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ hệ thống', tenantName: 'Maris' };
type Row = Record<string, any>;

interface Route {
  method: string;
  path: string;
  handler: string;
  guards: string;
  permission: string | null;
}

/**
 * Routes reachable without a user session, each with what protects it instead. Adding a public
 * route means adding it here, which a reviewer sees.
 */
const PUBLIC: Record<string, string> = {
  'GET health': 'liveness only',
  'GET about': 'product, version and public issuer keys (Desktop)',
  'POST auth/bootstrap': 'first owner only, refused once a user exists; rate limited',
  'POST auth/login': 'credentials; rate limited per IP and e-mail',
  'POST invitations/accept': 'one-time invitation token; rate limited',
  'POST license/check': 'signed license text; rate limited',
  'POST updates/feed': 'valid license; rate limited',
  'GET updates/download/:packageId': 'valid license, package granted to that install',
  'GET meta/webhook/:tenantId': 'Meta verify token',
  'POST meta/webhook/:tenantId': 'Meta signature over the raw body',
  'POST hooks/:tenantId/:connectorId': 'connector webhook secret',
  'POST agent/pair': 'one-time pairing string',
  'POST agent/heartbeat': 'device key',
  'POST agent/jobs/claim': 'device key',
  'POST agent/jobs/:id/progress': 'device key',
  'POST agent/jobs/:id/finish': 'device key',
  'POST agent/jobs/:id/outputs': 'device key',
  'GET agent/jobs/:id/files/:assetId': 'device key',
  'GET agent/jobs/:id/items/:itemId': 'device key',
  'GET agent/jobs/:id/workspace': 'device key',
  'GET agent/desktop/update': 'device key',
  'GET agent/desktop/update/:id/file': 'device key',
};
/** Signed in, but not inside a tenant: the user's own session and MFA. */
const USER_ONLY = ['GET auth/me', 'POST auth/logout', 'POST auth/mfa/totp/setup', 'POST auth/mfa/totp/verify'];
/** Device-authenticated: without the X-Maris-Device key they answer 401. */
const DEVICE = Object.keys(PUBLIC).filter((k) => / agent\/(?!pair)/.test(k));
/** Not a user table: the permission catalogue, users (global accounts) and their sessions. */
const NO_RLS = ['identity.permissions', 'identity.sessions', 'identity.users'];

function routes(app: INestApplication): Route[] {
  const out: Route[] = [];
  for (const m of app.get(ModulesContainer).values())
    for (const c of m.controllers.values()) {
      const cls = c.metatype as any;
      if (!cls?.prototype) continue;
      const base = Reflect.getMetadata(PATH_METADATA, cls) ?? '';
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, cls) ?? []) as { name: string }[];
      for (const key of Object.getOwnPropertyNames(cls.prototype)) {
        const d = Object.getOwnPropertyDescriptor(cls.prototype, key);
        if (key === 'constructor' || typeof d?.value !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, d.value);
        if (path === undefined) continue;
        const guards = [...classGuards, ...((Reflect.getMetadata(GUARDS_METADATA, d.value) ?? []) as { name: string }[])];
        out.push({
          method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, d.value)]!,
          path: `${base}/${path}`.replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
          handler: `${cls.name}.${key}`,
          guards: guards.map((g) => g.name).join('+'),
          permission: Reflect.getMetadata('maris:permission', d.value) ?? Reflect.getMetadata('maris:permission', cls) ?? null,
        });
      }
    }
  return out.sort((a, b) => `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`));
}

const ID = '01900000-0000-7000-8000-00000000f044';
const url = (r: Route) => `/api/v1/${r.path.replace(/:[A-Za-z]+/g, ID)}`;
const key = (r: Route) => `${r.method} ${r.path}`;

describe('Sprint 44 (e2e): security sweep', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let all: Route[];
  let tenantRoutes: Route[];
  let token: string;
  let tenantId: string;
  let memberToken: string;
  const redis = new Redis(REDIS_URL);
  const secretValue = `sk-test-${randomBytes(18).toString('hex')}`;
  const otherTenant = '01900000-0000-7000-8000-0000000044b1';
  const otherUser = '01900000-0000-7000-8000-0000000044b2';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  // One IP sends a few hundred requests per sweep: start each from an empty rate-limit window.
  const freshLimits = async () => {
    const keys = await redis.keys('rl:*');
    if (keys.length) await redis.del(...keys);
  };
  const send = (r: Route, headers: Record<string, string>) =>
    (http as any)[r.method.toLowerCase()](url(r)).set(headers).send({}) as Promise<request.Response>;

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp({ AI_ALLOW_PRIVATE_URLS: 'true' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as Row[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 'member44@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'Thành viên' }).expect(200)
    ).body.token;
    // Tenant A's data across several modules, holding the secret in places it must never come back from.
    const ref = (await http.post('/api/v1/secrets').set(as()).send({ name: 'openai.api_key', value: secretValue }).expect(201)).body.reference;
    await http
      .post('/api/v1/ai/providers')
      .set(as())
      .send({ name: 'OpenAI', kind: 'openai', baseUrl: 'http://127.0.0.1:9/v1', secretRef: ref, defaultModel: 'gpt-x' })
      .expect(201);
    await http.post('/api/v1/crm/contacts').set(as()).send({ name: 'Khách 44', phone: '0900000044' });
    // Tenant B with its own owner, outside the API.
    const sql = admin();
    await sql`INSERT INTO identity.tenants (id, name, slug) VALUES (${otherTenant}, 'Other', 'other44')`;
    await sql`INSERT INTO identity.users (id, email, display_name, password_hash) VALUES (${otherUser}, 'b44@example.com', 'B', 'x')`;
    await sql.end();
    all = routes(app);
    tenantRoutes = all.filter((r) => !PUBLIC[key(r)] && !USER_ONLY.includes(key(r)));
  });

  afterAll(async () => {
    await redis.quit();
    await app.close();
  });

  describe('every route is guarded', () => {
    it('finds the whole API', () => {
      expect(all.length).toBeGreaterThan(400);
      expect(new Set(all.map(key)).size).toBe(all.length);
    });

    it('declares AuthGuard, TenantGuard and a permission on every route but the reviewed ones', () => {
      const wrong = all.filter((r) => {
        if (PUBLIC[key(r)]) return r.guards !== '';
        if (USER_ONLY.includes(key(r))) return r.guards !== 'AuthGuard';
        return r.guards !== 'AuthGuard+TenantGuard' || !r.permission;
      });
      expect(wrong.map((r) => `${key(r)} ${r.handler} [${r.guards}] ${r.permission}`)).toEqual([]);
      // The reviewed lists name only routes that exist.
      expect([...Object.keys(PUBLIC), ...USER_ONLY].filter((k) => !all.some((r) => key(r) === k))).toEqual([]);
    });

    it('answers 401 without a session on every tenant and user route', async () => {
      await freshLimits();
      const wrong: string[] = [];
      for (const r of [...tenantRoutes, ...all.filter((x) => USER_ONLY.includes(key(x)))]) {
        const res = await send(r, {});
        if (res.status !== 401) wrong.push(`${key(r)} -> ${res.status}`);
      }
      expect(wrong).toEqual([]);
    });

    it('answers 401 without a valid device key on every device route', async () => {
      await freshLimits();
      const wrong: string[] = [];
      for (const r of all.filter((x) => DEVICE.includes(key(x)))) {
        // A malformed body is refused (400) before the key is looked at; nothing is read either way.
        const res = await send(r, { 'X-Maris-Device': 'maris-device-key-that-does-not-exist-0000' });
        if (res.status !== 401 && res.status !== 400) wrong.push(`${key(r)} -> ${res.status}`);
      }
      expect(wrong).toEqual([]);
    });

    it('refuses another tenant on every tenant route, whatever the user holds', async () => {
      await freshLimits();
      const wrong: string[] = [];
      for (const r of tenantRoutes) {
        const res = await send(r, { Authorization: `Bearer ${token}`, 'X-Tenant-Id': otherTenant });
        if (res.status !== 403 || res.body?.error?.code !== 'NOT_A_MEMBER') wrong.push(`${key(r)} -> ${res.status} ${res.body?.error?.code}`);
      }
      expect(wrong).toEqual([]);
    });

    it('refuses a member every route whose permission the member role lacks', async () => {
      const sql = admin();
      const held = new Set(
        (
          await sql`SELECT rp.permission_key AS k FROM identity.role_permissions rp JOIN identity.roles r ON r.id = rp.role_id
                    WHERE r.tenant_id = ${tenantId} AND r.key = 'member'`
        ).map((x) => x.k as string),
      );
      await sql.end();
      const lacking = tenantRoutes.filter((r) => !held.has(r.permission!));
      expect(lacking.length).toBeGreaterThan(100);
      await freshLimits();
      const wrong: string[] = [];
      for (const r of lacking) {
        const res = await send(r, as(memberToken));
        if (res.status !== 403 || res.body?.error?.code !== 'PERMISSION_DENIED') wrong.push(`${key(r)} -> ${res.status} ${res.body?.error?.code}`);
      }
      expect(wrong).toEqual([]);
    });

    it('refuses a write made with the session cookie but without the CSRF header', async () => {
      await freshLimits();
      const cookie = `maris_session=${token}`;
      const wrong: string[] = [];
      for (const r of [...tenantRoutes, ...all.filter((x) => USER_ONLY.includes(key(x)))].filter((x) => x.method !== 'GET')) {
        const res = await send(r, { Cookie: cookie, 'X-Tenant-Id': tenantId });
        if (res.status !== 403 || res.body?.error?.code !== 'CSRF_HEADER_MISSING') wrong.push(`${key(r)} -> ${res.status}`);
      }
      expect(wrong).toEqual([]);
      // The same cookie with the header is a valid session.
      await http.get('/api/v1/auth/me').set({ Cookie: cookie }).expect(200);
    });
  });

  describe('secrets never leave the vault', () => {
    it('is in no answer of any list or detail the owner can read', async () => {
      await freshLimits();
      const leaks: string[] = [];
      let read = 0;
      for (const r of tenantRoutes.filter((x) => x.method === 'GET' && !x.path.includes(':'))) {
        const res = await send(r, as());
        if (res.status === 200) read++;
        const text = res.text ?? (Buffer.isBuffer(res.body) ? res.body.toString('utf8') : '');
        if (text.includes(secretValue) || text.includes(secretValue.slice(8))) leaks.push(key(r));
      }
      expect(read).toBeGreaterThan(60);
      expect(leaks).toEqual([]);
    });

    it('is stored encrypted and is in no audit log or event', async () => {
      const sql = admin();
      const [vault] = await sql`SELECT count(*)::int AS n FROM security.secrets WHERE ciphertext LIKE ${'%' + secretValue.slice(8) + '%'}
                                 OR ciphertext LIKE ${'%' + Buffer.from(secretValue).toString('base64').slice(0, 24) + '%'}`;
      const [audit] = await sql`SELECT count(*)::int AS n FROM security.audit_logs WHERE metadata::text LIKE ${'%' + secretValue + '%'}`;
      const [events] = await sql`SELECT count(*)::int AS n FROM work.outbox_events WHERE payload::text LIKE ${'%' + secretValue + '%'}`;
      const [providers] = await sql`SELECT count(*)::int AS n FROM ai.providers p WHERE row_to_json(p)::text LIKE ${'%' + secretValue + '%'}`;
      await sql.end();
      expect([vault!.n, audit!.n, events!.n, providers!.n]).toEqual([0, 0, 0, 0]);
    });
  });

  describe('tenant isolation in the database', () => {
    const db = () => postgres(APP_URL, { max: 1, onnotice: () => {} });

    it('runs the API as a role that cannot skip RLS and owns no table', async () => {
      const sql = admin();
      const [role] = await sql`SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = 'maris_app'`;
      const owned = await sql`SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = 'maris_app'`;
      await sql.end();
      expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
      expect(owned).toEqual([]);
    });

    it('has RLS enabled, forced and a policy on every table the API can read', async () => {
      const sql = admin();
      const rows = await sql`
        SELECT n.nspname || '.' || c.relname AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
               (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = n.nspname AND p.tablename = c.relname) AS policies
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND has_table_privilege('maris_app', c.oid, 'SELECT')`;
      await sql.end();
      expect(rows.length).toBeGreaterThan(100);
      const wrong = rows.filter((r) => !NO_RLS.includes(r.t) && (!r.rls || !r.force || r.policies === 0)).map((r) => r.t);
      expect(wrong).toEqual([]);
    });

    it('ties every policy to the tenant in context, except the reviewed system jobs', async () => {
      const sql = admin();
      const pols = await sql`SELECT schemaname || '.' || tablename AS t, policyname AS name, qual, with_check FROM pg_policies`;
      await sql.end();
      const tenant = /tenant_id = maris_ctx\.tenant_id\(\)/;
      const system = /current_setting\('app\.system'::text, true\) = '([a-z_]+)'::text/;
      const jobs = new Set(['outbox_relay', 'meta_publisher', 'meta_inbox', 'meta_leads', 'meta_ads', 'youtube_uploader', 'tiktok_publisher', 'commerce_sync', 'web_sync', 'ads_sync']);
      // Memberships are found through the signed-in user before a tenant is chosen.
      const membership = ['identity.tenants', 'identity.tenant_members', 'identity.roles'];
      const wrong = pols.filter((p) => {
        for (const expr of [p.qual, p.with_check].filter(Boolean) as string[]) {
          if (tenant.test(expr) || (membership.includes(p.t) && /maris_ctx\.(user|tenant)_id\(\)/.test(expr))) continue;
          const job = system.exec(expr)?.[1];
          if (job && jobs.has(job) && !/OR|AND/.test(expr.replace(system, ''))) continue;
          return true;
        }
        return false;
      });
      expect(wrong.map((p) => `${p.t} ${p.name}: ${p.qual} / ${p.with_check}`)).toEqual([]);
    });

    it('refuses a row written for another tenant in every tenant table', async () => {
      const sql = admin();
      const tables = await sql`SELECT table_schema AS s, table_name AS t FROM information_schema.columns
                               WHERE column_name = 'tenant_id' AND table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1, 2`;
      await sql.end();
      expect(tables.length).toBeGreaterThan(100);
      const app = db();
      const wrong: string[] = [];
      for (const { s, t } of tables) {
        for (const ctx of [tenantId, '']) {
          try {
            await app.begin(async (tx) => {
              await tx`SELECT set_config('app.tenant_id', ${ctx}, true)`;
              await tx.unsafe(`INSERT INTO "${s}"."${t}" (tenant_id) VALUES ($1)`, [otherTenant]);
            });
            wrong.push(`${s}.${t} (${ctx || 'no tenant'}): inserted`);
          } catch (e) {
            // RLS rejects the row before any other constraint is looked at.
            if ((e as { code?: string }).code !== '42501') wrong.push(`${s}.${t}: ${(e as Error).message}`);
          }
        }
      }
      await app.end();
      expect(wrong).toEqual([]);
    });

    it('shows another tenant, or no tenant, none of the rows of any tenant table', async () => {
      const sql = admin();
      const tables = await sql`SELECT table_schema AS s, table_name AS t FROM information_schema.columns
                               WHERE column_name = 'tenant_id' AND table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY 1, 2`;
      let seeded = 0;
      for (const { s, t } of tables) if ((await sql.unsafe(`SELECT 1 FROM "${s}"."${t}" WHERE tenant_id = $1 LIMIT 1`, [tenantId])).length) seeded++;
      await sql.end();
      // The probe means something only if tenant A has rows in many tables.
      expect(seeded).toBeGreaterThan(8);
      const app = db();
      const seen: string[] = [];
      for (const { s, t } of tables) {
        for (const [ctxTenant, ctxUser] of [[otherTenant, otherUser], ['', '']]) {
          const rows = await app.begin(async (tx) => {
            await tx`SELECT set_config('app.tenant_id', ${ctxTenant!}, true), set_config('app.user_id', ${ctxUser!}, true)`;
            return tx.unsafe(`SELECT count(*)::int AS n FROM "${s}"."${t}" WHERE tenant_id = $1`, [tenantId]);
          });
          if (rows[0]!.n) seen.push(`${s}.${t} as ${ctxTenant || 'no tenant'}: ${rows[0]!.n}`);
        }
      }
      await app.end();
      expect(seen).toEqual([]);
    });
  });

  describe('HTTP hardening', () => {
    it('sends security headers and hides the framework', async () => {
      const res = await http.get('/api/v1/health').expect(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['strict-transport-security']).toContain('max-age=');
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    });

    it('allows cross-origin calls only from the web origin', async () => {
      const evil = await http.options('/api/v1/auth/me').set({ Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' });
      // The browser compares this with the caller's origin: never the caller's own, never a wildcard.
      expect(evil.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    });

    it('renders no raw HTML or code in the web and Desktop pages (XSS)', () => {
      const root = join(__dirname, '..', '..');
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          if (f === 'node_modules' || f === '.next' || f === 'target') continue;
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(tsx?|jsx?)$/.test(f)) files.push(p);
        }
      };
      for (const d of ['web/app', 'web/components', 'web/lib', 'desktop/ui']) walk(join(root, d));
      expect(files.length).toBeGreaterThan(50);
      const risky = /dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/;
      expect(files.filter((f) => risky.test(readFileSync(f, 'utf8'))).map((f) => f.slice(root.length + 1))).toEqual([]);
    });

    it('builds every API query with parameters: no raw SQL text in the API (SQL injection)', () => {
      const src = join(__dirname, '..', 'src');
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (f.endsWith('.ts') && !f.endsWith('.spec.ts')) files.push(p);
        }
      };
      walk(src);
      expect(files.filter((f) => /sql\.raw\(|\.unsafe\(/.test(readFileSync(f, 'utf8')))).toEqual([]);
    });

    it('does not echo a SQL injection attempt as data or as an error', async () => {
      await freshLimits();
      const res = await http.post('/api/v1/auth/login').send({ email: "x' OR '1'='1", password: "' OR 1=1 --" });
      expect([400, 401]).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toMatch(/syntax|postgres|select /i);
    });
  });
});
