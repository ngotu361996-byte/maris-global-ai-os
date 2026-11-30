/**
 * MARIS load test (spec Part 40): simulated tenants, each with its own owner and session, send a
 * mix of everyday requests to a test install. Pure parts live here so they are unit-tested.
 */

export interface Op {
  name: string;
  method: 'GET' | 'POST';
  path: string;
  weight: number;
  /** Body for writes; `n` makes each one unique, `tag` marks the tenant that wrote it. */
  body?: (tag: string, n: number) => unknown;
}

function day(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

/** What a person does most: open pages and lists, sometimes add a customer (a write with audit). */
export const OPS: Op[] = [
  { name: 'me', method: 'GET', path: '/auth/me', weight: 10 },
  { name: 'tenant', method: 'GET', path: '/tenants/current', weight: 5 },
  { name: 'dashboard', method: 'GET', path: '/dashboard', weight: 10 },
  { name: 'crm.list', method: 'GET', path: '/crm/contacts', weight: 15 },
  { name: 'crm.create', method: 'POST', path: '/crm/contacts', weight: 10, body: (tag, n) => ({ name: `${tag} khách ${n}`, tags: ['loadtest'] }) },
  { name: 'ai.providers', method: 'GET', path: '/ai/providers', weight: 5 },
  { name: 'ai.skills', method: 'GET', path: '/ai/skills', weight: 5 },
  { name: 'content.items', method: 'GET', path: '/content/items', weight: 10 },
  { name: 'workflows', method: 'GET', path: '/workflows', weight: 5 },
  { name: 'devices', method: 'GET', path: '/devices', weight: 5 },
  { name: 'finance.revenue', method: 'GET', path: `/finance/revenue?from=${day(-29)}&to=${day(0)}`, weight: 5 },
  { name: 'audit', method: 'GET', path: '/audit-logs', weight: 5 },
];

/** Picks an operation by weight; `r` in [0, 1). */
export function pick(ops: Op[], r: number): Op {
  const total = ops.reduce((s, o) => s + o.weight, 0);
  let x = r * total;
  for (const o of ops) {
    x -= o.weight;
    if (x < 0) return o;
  }
  return ops[ops.length - 1]!;
}

/** Nearest-rank percentile of sorted values. */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

export interface Sample {
  op: string;
  ms: number;
  status: number;
}

export interface OpStats {
  op: string;
  count: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface Summary {
  requests: number;
  errors: number;
  errorRate: number;
  rps: number;
  p50: number;
  p95: number;
  p99: number;
  byStatus: Record<string, number>;
  ops: OpStats[];
}

const round = (n: number) => Math.round(n * 10) / 10;

export function summarize(samples: Sample[], seconds: number): Summary {
  const ok = (s: Sample) => s.status >= 200 && s.status < 300;
  const stats = (list: Sample[]) => {
    const ms = list.map((s) => s.ms).sort((a, b) => a - b);
    return { p50: round(percentile(ms, 50)), p95: round(percentile(ms, 95)), p99: round(percentile(ms, 99)), max: round(ms[ms.length - 1] ?? 0) };
  };
  const byOp = new Map<string, Sample[]>();
  const byStatus: Record<string, number> = {};
  for (const s of samples) {
    byOp.set(s.op, [...(byOp.get(s.op) ?? []), s]);
    byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
  }
  const errors = samples.filter((s) => !ok(s)).length;
  return {
    requests: samples.length,
    errors,
    errorRate: samples.length ? round((errors / samples.length) * 100) : 0,
    rps: seconds > 0 ? round(samples.length / seconds) : 0,
    ...(({ max: _max, ...rest }) => rest)(stats(samples)),
    byStatus,
    ops: [...byOp.entries()]
      .map(([op, list]) => ({ op, count: list.length, errors: list.filter((s) => !ok(s)).length, ...stats(list) }))
      .sort((a, b) => a.op.localeCompare(b.op)),
  };
}

/** A distinct private client address per tenant, so per-IP rate limits apply as in real use. */
export function clientAddress(i: number): string {
  const n = i + 1;
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

/**
 * Load is only made against a test database (its name contains "loadtest", or the operator names
 * it explicitly) and a local API unless allowed: never production by accident (spec Part 40).
 */
export function checkTarget(opts: { dbName: string; apiUrl: string; allowDb?: string; allowRemoteApi?: boolean }): string | null {
  if (!/loadtest/i.test(opts.dbName) && opts.allowDb !== opts.dbName)
    return `Database "${opts.dbName}" is not a load test database. Use one whose name contains "loadtest", or pass --allow-db ${opts.dbName}.`;
  let host: string;
  try {
    host = new URL(opts.apiUrl).hostname;
  } catch {
    return `Invalid API address: ${opts.apiUrl}`;
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) && !opts.allowRemoteApi)
    return `API ${host} is not on this machine. Pass --allow-remote-api only for a test install you are allowed to load.`;
  return null;
}

/** A person's pause between two clicks: the mean ± half, never negative. */
export function thinkTime(meanMs: number, r: number): number {
  return Math.max(0, Math.round(meanMs * (0.5 + r)));
}

/** Markdown table of a run, for docs and CI summaries. */
export function markdown(title: string, s: Summary, extra: Record<string, string | number>): string {
  const lines = [
    `### ${title}`,
    '',
    ...Object.entries(extra).map(([k, v]) => `- ${k}: ${v}`),
    `- Requests: ${s.requests}, ${s.rps}/s; errors ${s.errors} (${s.errorRate} %); p50 ${s.p50} ms, p95 ${s.p95} ms, p99 ${s.p99} ms`,
    `- Status: ${Object.entries(s.byStatus)
      .map(([k, v]) => `${k}×${v}`)
      .join(', ')}`,
    '',
    '| Operation | Requests | Errors | p50 ms | p95 ms | p99 ms | max ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...s.ops.map((o) => `| ${o.op} | ${o.count} | ${o.errors} | ${o.p50} | ${o.p95} | ${o.p99} | ${o.max} |`),
    '',
  ];
  return lines.join('\n');
}
