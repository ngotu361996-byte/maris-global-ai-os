import type { INestApplication } from '@nestjs/common';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { admin, resetDatabase, startApp } from './helpers';
import { apiMarkdown, databaseMarkdown, templatesMarkdown } from './handover-docs';
import { routes } from './routes';

/**
 * Handover (spec Part 42): the generated documents match the code, every one of the 26 deliverables
 * in docs/HANDOVER.md points at files that exist, and no document links to a file that is gone.
 */
const ROOT = join(__dirname, '..', '..', '..');
const DOCS = join(ROOT, 'docs');

function check(file: string, content: string) {
  const path = join(DOCS, file);
  if (process.env.UPDATE_DOCS === '1') writeFileSync(path, content);
  expect(existsSync(path)).toBe(true);
  // Compare line by line so a failure names the first line that changed.
  const want = content.split('\n');
  const have = readFileSync(path, 'utf8').split('\n');
  const first = want.findIndex((l, i) => l !== have[i]);
  expect({ file, line: first < 0 && want.length === have.length ? null : first + 1, now: want[first] ?? null }).toEqual({ file, line: null, now: null });
}

/** Relative links of a Markdown file: [text](path) without http and anchors. */
function links(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!).filter((l) => !/^(https?:|mailto:|#)/.test(l)).map((l) => l.split('#')[0]!);
}

describe('Sprint 50 (e2e): handover documents', () => {
  let app: INestApplication;
  const db = admin();

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp();
  });
  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('API documentation lists every route with its permission and body fields', () => {
    const rs = routes(app);
    const md = apiMarkdown(rs);
    for (const r of rs) expect(md).toContain(`| ${r.method} | \`/${r.path}\` |`);
    // The body of a route checked by Zod has its fields listed.
    expect(md).toMatch(/\| PUT \| `\/demo\/acceptance\/:center` \| acceptance\.manage \| `status`: pass\/fail\/skip, `note\?`: string \|/);
    check('API.md', md);
  });

  it('database schema documents every table and its row-level security', async () => {
    const md = await databaseMarkdown(db);
    const [{ n }] = (await db`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'public')`) as { n: number }[];
    expect((md.match(/^\| `/gm) ?? []).length).toBe(n);
    expect(md).toContain('| `acceptance` | bật, ép buộc |');
    check('DATABASE.md', md);
  });

  it('templates document lists every starter agent, skill, workflow and connector', () => {
    const md = templatesMarkdown();
    expect(md).toContain('AI Agent (34');
    expect(md).toContain('Chưa kích hoạt');
    check('TEMPLATES.md', md);
  });

  it('the handover list has the 26 deliverables of Part 42, each pointing at files that exist', () => {
    const handover = join(DOCS, 'HANDOVER.md');
    const rows = readFileSync(handover, 'utf8')
      .split('\n')
      .filter((l) => /^\| \d+ \|/.test(l));
    expect(rows.map((r) => Number(r.split('|')[1]))).toEqual(Array.from({ length: 26 }, (_, i) => i + 1));
    // Each deliverable names where it is (a link to a file or folder of this repository).
    expect(rows.filter((r) => !/\]\([^)]+\)/.test(r))).toEqual([]);
  });

  it('no handover document links to a missing file', () => {
    const files = [
      'README.md',
      'docs/HANDOVER.md',
      'docs/USER_GUIDE.md',
      'docs/ADMIN_GUIDE.md',
      'docs/DEVELOPER_GUIDE.md',
      'docs/RELEASE_NOTES.md',
      'docs/RELEASE_CHECKLIST.md',
      'docs/ROADMAP.md',
      'docs/DEMO.md',
      'docs/phases/phase-13-demo.md',
    ].map((f) => join(ROOT, f));
    const missing: string[] = [];
    for (const f of files) {
      expect([f, existsSync(f)]).toEqual([f, true]);
      for (const l of links(f)) if (!existsSync(resolve(dirname(f), decodeURI(l)))) missing.push(`${f.slice(ROOT.length + 1)} -> ${l}`);
    }
    expect(missing).toEqual([]);
  });
});
