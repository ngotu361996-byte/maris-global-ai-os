#!/usr/bin/env node
/**
 * pnpm loadtest -- --tenants 100 --seconds 60 [--users-per-tenant 1] [--think-ms 1000] [--max-p95 ms]
 *
 * Seeds simulated tenants straight into a TEST database (an owner, the built-in roles copied from
 * the first tenant, a session), then sends a weighted mix of everyday requests to the API and
 * reports throughput, latency and errors. Afterwards every tenant must see only its own customers.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cpus, totalmem } from 'node:os';
import { writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { OPS, checkTarget, clientAddress, markdown, pick, summarize, thinkTime, type Sample } from './index';

interface Args {
  api: string;
  db: string;
  tenants: number;
  seconds: number;
  users: number;
  thinkMs: number;
  out?: string;
  md?: string;
  allowDb?: string;
  allowRemoteApi: boolean;
  maxP95?: number;
}

function parse(argv: string[]): Args {
  const get = (k: string) => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    api: (get('api') ?? process.env.MARIS_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, ''),
    db: get('db') ?? process.env.DATABASE_ADMIN_URL ?? 'postgres://maris:maris_dev@localhost:5432/maris_loadtest',
    tenants: Number(get('tenants') ?? 10),
    seconds: Number(get('seconds') ?? 30),
    users: Number(get('users-per-tenant') ?? 1),
    thinkMs: Number(get('think-ms') ?? 1000),
    out: get('out'),
    md: get('md'),
    allowDb: get('allow-db'),
    allowRemoteApi: argv.includes('--allow-remote-api'),
    maxP95: get('max-p95') ? Number(get('max-p95')) : undefined,
  };
}

interface Tenant {
  i: number;
  id: string;
  tag: string;
  token: string;
  ip: string;
  created: string[];
}

async function api(a: Args, t: Tenant, method: string, path: string, body?: unknown) {
  const started = performance.now();
  const res = await fetch(`${a.api}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${t.token}`,
      'X-Tenant-Id': t.id,
      'X-Forwarded-For': t.ip,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, ms: performance.now() - started, text };
}

/** First tenant on the database: its built-in roles are the template for every simulated tenant. */
async function template(sql: postgres.Sql, a: Args) {
  let [t] = await sql`SELECT id FROM identity.tenants ORDER BY created_at LIMIT 1`;
  if (!t) {
    const res = await fetch(`${a.api}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.255.255.254' },
      body: JSON.stringify({ email: 'loadtest-owner@example.com', password: randomBytes(18).toString('base64url'), displayName: 'Load test', tenantName: 'Load test' }),
    });
    if (!res.ok) throw new Error(`bootstrap failed: ${res.status} ${await res.text()}`);
    [t] = await sql`SELECT id FROM identity.tenants ORDER BY created_at LIMIT 1`;
  }
  return t!.id as string;
}

async function seed(sql: postgres.Sql, from: string, count: number, run: string): Promise<Tenant[]> {
  const out: Tenant[] = [];
  for (let i = 0; i < count; i++) {
    const id = randomUUID();
    const userId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const tag = `lt-${run}-${i}`;
    await sql.begin(async (tx) => {
      await tx`INSERT INTO identity.tenants (id, name, slug, created_by) VALUES (${id}, ${'Load test ' + i}, ${tag}, ${userId})`;
      // A hash no password matches: these owners can only use the seeded session.
      await tx`INSERT INTO identity.users (id, email, display_name, password_hash) VALUES (${userId}, ${tag + '@loadtest.invalid'}, ${'Chủ ' + i}, '!loadtest')`;
      await tx`
        WITH src AS (SELECT id, key, name FROM identity.roles WHERE tenant_id = ${from} AND builtin),
             ins AS (INSERT INTO identity.roles (id, tenant_id, key, name, builtin)
                     SELECT gen_random_uuid(), ${id}, key, name, true FROM src RETURNING id, key)
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
        SELECT ${id}, ins.id, rp.permission_key FROM ins
        JOIN src ON src.key = ins.key JOIN identity.role_permissions rp ON rp.role_id = src.id`;
      await tx`INSERT INTO identity.tenant_members (tenant_id, user_id, role_id)
               SELECT ${id}, ${userId}, id FROM identity.roles WHERE tenant_id = ${id} AND key = 'owner'`;
      await tx`INSERT INTO identity.sessions (id, user_id, token_hash, expires_at)
               VALUES (${randomUUID()}, ${userId}, ${createHash('sha256').update(token).digest()}, now() + interval '1 day')`;
    });
    out.push({ i, id, tag, token, ip: clientAddress(i), created: [] });
  }
  return out;
}

async function main() {
  const a = parse(process.argv.slice(2));
  const sql = postgres(a.db, { max: 4, onnotice: () => {} });
  const [{ db }] = (await sql`SELECT current_database() AS db`) as unknown as [{ db: string }];
  const refused = checkTarget({ dbName: db, apiUrl: a.api, allowDb: a.allowDb, allowRemoteApi: a.allowRemoteApi });
  if (refused) {
    console.error(refused);
    await sql.end();
    process.exit(2);
  }
  const health = await fetch(`${a.api}/health`).catch(() => null);
  if (!health?.ok) throw new Error(`API not answering at ${a.api}/health`);

  const run = randomBytes(3).toString('hex');
  const from = await template(sql, a);
  let t0 = performance.now();
  const tenants = await seed(sql, from, a.tenants, run);
  const seedSeconds = (performance.now() - t0) / 1000;
  console.log(`seeded ${tenants.length} tenants in ${seedSeconds.toFixed(1)} s`);

  // Each tenant has its own people (virtual users): click, wait a moment, click again, from the
  // tenant's own address. The pause is what separates a real office from a flood from one address.
  const samples: Sample[] = [];
  let n = 0;
  const deadline = performance.now() + a.seconds * 1000;
  t0 = performance.now();
  const person = async (t: Tenant) => {
    await new Promise((ok) => setTimeout(ok, Math.random() * a.thinkMs));
    while (performance.now() < deadline) {
      const op = pick(OPS, Math.random());
      const k = n++;
      try {
        const r = await api(a, t, op.method, op.path, op.body?.(t.tag, k));
        samples.push({ op: op.name, ms: r.ms, status: r.status });
        if (op.name === 'crm.create' && r.status === 201) t.created.push(`${t.tag} khách ${k}`);
      } catch {
        samples.push({ op: op.name, ms: 0, status: 0 });
      }
      await new Promise((ok) => setTimeout(ok, thinkTime(a.thinkMs, Math.random())));
    }
  };
  await Promise.all(tenants.flatMap((t) => Array.from({ length: a.users }, () => person(t))));
  const seconds = (performance.now() - t0) / 1000;

  // Isolation under load: each tenant's customer list holds only what that tenant wrote.
  const leaks: string[] = [];
  let checked = 0;
  for (const t of tenants.filter((x) => x.created.length)) {
    let r = await api(a, t, 'GET', '/crm/contacts');
    for (let tries = 0; r.status === 429 && tries < 3; tries++) {
      await new Promise((ok) => setTimeout(ok, 61_000));
      r = await api(a, t, 'GET', '/crm/contacts');
    }
    if (r.status !== 200) {
      leaks.push(`${t.tag}: list answered ${r.status}`);
      continue;
    }
    const body = JSON.parse(r.text) as { items?: { name: string }[] } | { name: string }[];
    const items = Array.isArray(body) ? body : (body.items ?? []);
    checked++;
    for (const c of items) if (!c.name.startsWith(`${t.tag} `)) leaks.push(`${t.tag} sees "${c.name}"`);
    // The list shows the newest 300.
    if (items.length < 300 && !t.created.every((name) => items.some((c) => c.name === name))) leaks.push(`${t.tag} misses its own customers`);
  }

  const summary = summarize(samples, seconds);
  const machine = { cpus: cpus().length, cpuModel: cpus()[0]?.model ?? '', memoryGb: Math.round(totalmem() / 2 ** 30) };
  const result = { run, tenants: a.tenants, usersPerTenant: a.users, thinkMs: a.thinkMs, seconds: Math.round(seconds), seedSeconds: Math.round(seedSeconds), machine, isolation: { checked, leaks }, summary };
  const md = markdown(`${a.tenants} tenant × ${a.users} người, nghỉ ${a.thinkMs} ms giữa hai thao tác, ${Math.round(seconds)} giây`, summary, {
    Machine: `${machine.cpus} CPU (${machine.cpuModel}), ${machine.memoryGb} GB RAM`,
    'Isolation check': `${checked} tenants, ${leaks.length} leaks`,
  });
  console.log(md);
  if (a.out) writeFileSync(a.out, JSON.stringify(result, null, 2));
  if (a.md) writeFileSync(a.md, md);
  await sql.end();
  // Leaks fail the run; so do server errors. Rate limiting (429) is reported, not a failure.
  const serverErrors = samples.filter((s) => s.status === 0 || s.status >= 500).length;
  const slow = a.maxP95 !== undefined && summary.p95 > a.maxP95;
  if (leaks.length || serverErrors || slow) {
    console.error(`FAILED: ${leaks.length} isolation leaks, ${serverErrors} server errors${slow ? `, p95 ${summary.p95} ms over ${a.maxP95} ms` : ''}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
