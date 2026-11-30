import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admin, resetDatabase, startApp } from './helpers';
import { startGitServer, type GitServer } from './git-server';

const OWNER = { email: 'owner48@example.com', password: 'mat-khau-rat-dai-123', displayName: 'Chủ shop', tenantName: 'Maris Fishing' };
const TOKEN = 'test-token-test-token-48';
type Row = Record<string, any>;

const beat = { cpuPct: 10, ramUsedMb: 4000, ramTotalMb: 16000, diskUsedGb: 100, diskTotalGb: 500, gpus: [], cpuTempC: null, capabilities: ['diagnostics', 'code.run', 'dev.test'] };
const step = (name: string, phase: string, exitCode: number | null, output = '', skipped = false) => ({
  name,
  phase,
  exitCode,
  timedOut: false,
  skipped,
  durationMs: 1000,
  output,
  truncated: false,
});
/** A real 1×1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const DEMO = { command: 'corepack pnpm start', port: 3000, pages: ['/', '/san-pham', '/'] };

/**
 * Build DEMO and preview (spec Part 30, steps 14 and 15): after the tests of a change pass, the Code
 * Runner runs the built application and sends a screenshot of each page; the people who approve the
 * change see them, and a page that does not work holds the release.
 */
describe('Sprint 48 (e2e): Build DEMO and preview', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let git: GitServer;
  const root = mkdtempSync(join(tmpdir(), 'maris-dev48-'));
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let repoId: string;
  const RUNNER = { id: '', key: '' };
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const agent = (key: string) => ({ 'X-Maris-Device': key });
  const workspace = async (title: string) => (await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title }).expect(201)).body.id as string;
  const put = async (ws: string, path: string, content: string) => {
    const f = await http.get(`/api/v1/dev/workspaces/${ws}/file`).query({ path }).set(as());
    return http.put(`/api/v1/dev/workspaces/${ws}/file`).set(as()).send({ path, content, baseHash: f.status === 200 ? f.body.hash : null }).expect(200);
  };
  const commit = (ws: string, message: string) => http.post(`/api/v1/dev/workspaces/${ws}/commit`).set(as()).send({ message }).expect(201);
  const submit = (ws: string, body: Row) => http.post(`/api/v1/dev/workspaces/${ws}/upgrades`).set(as()).send(body);
  const claim = async () => (await http.post('/api/v1/agent/jobs/claim').set(agent(RUNNER.key)).send({}).expect(200)).body.job as Row;
  const shot = (jobId: string, index: number, body: Buffer, key = RUNNER.key) =>
    http.post(`/api/v1/agent/jobs/${jobId}/previews/${index}`).set(agent(key)).set('Content-Type', 'image/png').send(body);
  const runOf = async (id: string, t = token) => (await http.get(`/api/v1/dev/test-runs/${id}`).set(as(t)).expect(200)).body as Row;
  const profile = (demo: Row | null) =>
    http
      .put(`/api/v1/dev/repos/${repoId}/test-profile`)
      .set(as())
      .send({ profile: { image: 'node:22', setup: null, steps: [{ name: 'Build', command: 'corepack pnpm build' }], services: [], env: {}, demo } });

  beforeAll(async () => {
    await resetDatabase();
    git = await startGitServer(TOKEN);
    app = await startApp({ DEV_WORKSPACE_DIR: root, DEV_GIT_ALLOW_PRIVATE_URLS: 'true' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's48.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;
    await http.post('/api/v1/secrets').set(as()).send({ name: 'github.token', value: TOKEN }).expect(201);
    repoId = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Shop', remoteUrl: `${git.url}/shop.git`, secretName: 'github.token' }).expect(201)).body.id;
    for (let i = 0; i < 100; i++) {
      if ((await http.get(`/api/v1/dev/repos/${repoId}`).set(as()).expect(200)).body.status === 'ready') break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    const c = (await http.post('/api/v1/devices').set(as()).send({ name: 'CODE-01', kind: 'code_runner' }).expect(201)).body;
    const p = (await http.post('/api/v1/agent/pair').send({ pairing: c.pairing, info: { hostname: 'CODE-01' } }).expect(200)).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat).expect(200);
    Object.assign(RUNNER, { id: c.device.id, key: p.token });
  });

  afterAll(async () => {
    await app.close();
    await git.close();
    await db.end();
  });

  it('checks the DEMO set-up of a repository', async () => {
    expect((await profile({ ...DEMO, pages: [] }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await profile({ ...DEMO, pages: ['san-pham'] }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await profile({ ...DEMO, pages: ['/a b'] }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await profile({ ...DEMO, port: 80 }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await profile({ ...DEMO, pages: Array.from({ length: 9 }, (_, i) => `/p${i}`) }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    // Members cannot change it.
    await http.put(`/api/v1/dev/repos/${repoId}/test-profile`).set(as(memberToken)).send({ profile: null }).expect(403);
    const saved = (await profile(DEMO).expect(200)).body as Row;
    expect(saved.demo).toEqual({ command: 'corepack pnpm start', port: 3000, pages: ['/', '/san-pham'], readySeconds: 120 });
    const [audit] = await db`SELECT metadata FROM security.audit_logs WHERE action = 'dev.test_profile_saved' ORDER BY seq DESC LIMIT 1`;
    expect(audit!.metadata.demo).toEqual(['/', '/san-pham']);
  });

  it('shows the screenshots of each page with the change, and lets it be released', async () => {
    const ws = await workspace('Trang sản phẩm');
    await put(ws, 'web/san-pham.html', '<h1>Sản phẩm</h1>\n');
    await commit(ws, 'Thêm trang sản phẩm');
    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    expect(run.demo).toEqual([
      { index: 0, page: '/', status: null, ok: false, error: null, hasImage: false },
      { index: 1, page: '/san-pham', status: null, ok: false, error: null, hasImage: false },
    ]);
    const job = await claim();
    expect(job.kind).toBe('dev.test');
    expect(job.input.profile.demo.pages).toEqual(['/', '/san-pham']);

    // Only a PNG, only the pages of the run, only from the machine running it.
    expect((await shot(job.id, 0, Buffer.from('<svg onload=alert(1)>')).expect(415)).body.error.code).toBe('DEV_DEMO_NOT_PNG');
    expect((await shot(job.id, 2, PNG).expect(400)).body.error.code).toBe('DEV_DEMO_PAGE_NOT_IN_RUN');
    await shot(job.id, 0, PNG, 'wrong-key').expect(401);
    expect((await shot(job.id, 0, PNG).expect(201)).body).toEqual({ index: 0, duplicate: false });
    expect((await shot(job.id, 0, Buffer.concat([PNG, Buffer.from('x')])).expect(201)).body).toEqual({ index: 0, duplicate: true });
    await shot(job.id, 1, PNG).expect(201);
    expect((await shot(job.id, 1, Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)])).expect(201)).body.duplicate).toBe(true);

    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(RUNNER.key))
      .send({
        status: 'completed',
        result: {
          steps: [step('Build', 'step', 0), step('Build DEMO', 'demo', 0, 'Ứng dụng đã chạy\n/: 200\n/san-pham: 200')],
          demo: [
            { index: 0, page: '/', status: 200, ok: true, error: null },
            { index: 1, page: '/san-pham', status: 200, ok: true, error: null },
            { index: 7, page: '/khac', status: 200, ok: true, error: null },
          ],
        },
      })
      .expect(200);
    const done = await runOf(run.id);
    expect(done.status).toBe('passed');
    expect(done.demo).toEqual([
      { index: 0, page: '/', status: 200, ok: true, error: null, hasImage: true },
      { index: 1, page: '/san-pham', status: 200, ok: true, error: null, hasImage: true },
    ]);
    // The screenshot, for people who can read the studio (not members), as an inert image.
    await http.get(`/api/v1/dev/test-runs/${run.id}/previews/1`).set(as(memberToken)).expect(403);
    const img = await http.get(`/api/v1/dev/test-runs/${run.id}/previews/1`).set(as()).buffer(true).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['content-security-policy']).toContain("default-src 'none'");
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);
    await http.get(`/api/v1/dev/test-runs/${run.id}/previews/5`).set(as()).expect(404);
    // Too late to send more: the job has finished.
    await shot(job.id, 1, PNG).expect(403);

    const u = (await submit(ws, { title: 'Trang sản phẩm' }).expect(201)).body as Row;
    expect(u.testRunId).toBe(run.id);
    expect((u.checks as Row[]).find((c) => c.key === 'demo')).toMatchObject({ status: 'ok', label: 'Bản DEMO', detail: '2 trang chạy được; xem ảnh chụp trước khi duyệt' });
    expect(u.blockers).toEqual([]);
    const audit = await db`SELECT metadata FROM security.audit_logs WHERE action = 'dev.test_finished' AND metadata->>'runId' = ${run.id}`;
    expect(audit[0]!.metadata).toMatchObject({ status: 'passed', demoPages: 2, demoOk: 2 });
  });

  it('holds a change whose DEMO has a broken page, and lists the page as an error', async () => {
    const ws = await workspace('Sửa trang chủ');
    await put(ws, 'web/index.html', '<h1>Trang chủ mới</h1>\n');
    await commit(ws, 'Sửa trang chủ');
    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    const job = await claim();
    await shot(job.id, 0, PNG).expect(201);
    await shot(job.id, 1, PNG).expect(201);
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(RUNNER.key))
      .send({
        status: 'completed',
        result: {
          steps: [step('Build', 'step', 0), step('Build DEMO', 'demo', 1, 'Ứng dụng đã chạy\n/: 200\n/san-pham: 500\n--- Nhật ký ứng dụng ---\nTypeError: x is undefined')],
          demo: [
            { index: 0, page: '/', status: 200, ok: true, error: null },
            { index: 1, page: '/san-pham', status: 500, ok: true, error: null },
          ],
        },
      })
      .expect(200);
    const done = await runOf(run.id);
    expect(done.status).toBe('failed');
    expect(done.demo.map((d: Row) => [d.page, d.status, d.ok, d.hasImage])).toEqual([
      ['/', 200, true, true],
      ['/san-pham', 500, false, true],
    ]);
    expect(done.errors).toEqual([{ step: 'Build DEMO', kind: 'runtime', file: null, line: null, column: null, code: 'HTTP_500', message: 'Trang /san-pham: HTTP 500' }]);
    const errs = (await http.get('/api/v1/dev/errors').set(as()).expect(200)).body as Row[];
    expect(errs.find((e) => e.run.id === run.id)).toBeTruthy();

    const u = (await submit(ws, { title: 'Sửa trang chủ' }).expect(201)).body as Row;
    expect((u.checks as Row[]).find((c) => c.key === 'demo')).toMatchObject({ status: 'fail', detail: '/san-pham: HTTP 500' });
    expect((u.checks as Row[]).find((c) => c.key === 'tests')).toMatchObject({ status: 'fail' });
    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(409)).body.error.code).toBe('DEV_RELEASE_BLOCKED');
  });

  it('builds no DEMO when the tests fail, and says so', async () => {
    const ws = await workspace('Lỗi build');
    await put(ws, 'web/x.html', 'x\n');
    await commit(ws, 'Lỗi');
    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    const job = await claim();
    await http
      .post(`/api/v1/agent/jobs/${job.id}/finish`)
      .set(agent(RUNNER.key))
      .send({ status: 'completed', result: { steps: [step('Build', 'step', 2, 'src/a.ts(1,1): error TS1005: x'), step('Build DEMO', 'demo', null, '', true)] } })
      .expect(200);
    const done = await runOf(run.id);
    expect(done.status).toBe('failed');
    expect(done.demo.every((d: Row) => !d.ok && !d.hasImage)).toBe(true);
    const u = (await submit(ws, { title: 'Lỗi build' }).expect(201)).body as Row;
    expect((u.checks as Row[]).find((c) => c.key === 'demo')).toMatchObject({ status: 'warn', detail: 'Chưa dựng bản DEMO vì kiểm thử chưa đạt' });
  });

  it('keeps screenshots to their tenant', async () => {
    const [run] = await db`SELECT id FROM dev.test_runs WHERE tenant_id = ${tenantId} AND status = 'passed' LIMIT 1`;
    const other = '01900000-0000-7000-8000-0000000048b1';
    await db`INSERT INTO identity.tenants (id, name, slug) VALUES (${other}, 'Other', 'other48')`;
    // Not a member of that tenant: refused before anything is read.
    await http.get(`/api/v1/dev/test-runs/${run!.id}/previews/0`).set({ Authorization: `Bearer ${token}`, 'X-Tenant-Id': other }).expect(403);
    // The rows are under RLS like every tenant table.
    const [rls] = await db`SELECT relrowsecurity AS on, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'dev.test_previews'::regclass`;
    expect(rls).toMatchObject({ on: true, forced: true });
  });
});
