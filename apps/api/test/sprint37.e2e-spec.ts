import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admin, resetDatabase, startApp } from './helpers';
import { FakeAi } from './fake-ai';
import { startGitServer, type GitServer } from './git-server';

const OWNER = {
  email: 'owner37@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};
const TOKEN = 'test-token-test-token-37';
type Row = Record<string, any>;

const beat = (capabilities: string[]) => ({
  cpuPct: 10,
  ramUsedMb: 4000,
  ramTotalMb: 16000,
  diskUsedGb: 100,
  diskTotalGb: 500,
  gpus: [],
  cpuTempC: null,
  capabilities,
});

const PROFILE = {
  image: 'node:22',
  setup: 'corepack pnpm install',
  steps: [
    { name: 'Build', command: 'corepack pnpm build' },
    { name: 'Kiểm thử', command: 'corepack pnpm test' },
  ],
  services: ['postgres'],
  env: { NODE_ENV: 'test' },
};

const step = (name: string, phase: string, exitCode: number | null, output = '', extra: Row = {}) => ({
  name,
  phase,
  exitCode,
  timedOut: false,
  skipped: false,
  durationMs: 1200,
  output,
  truncated: false,
  ...extra,
});

describe('Sprint 37 (e2e): Test Center and Error Center', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let git: GitServer;
  const root = mkdtempSync(join(tmpdir(), 'maris-dev37-'));
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let repoId: string;
  let providerA: string;
  const RUNNER = { id: '', key: '' };
  const PC = { id: '', key: '' };
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const agent = (key: string) => ({ 'X-Maris-Device': key });
  const claim = async (key: string) => (await http.post('/api/v1/agent/jobs/claim').set(agent(key)).send({}).expect(200)).body.job as Row | null;
  const workspace = async (title: string) =>
    (await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title }).expect(201)).body.id as string;
  const put = (ws: string, path: string, content: string) =>
    http.put(`/api/v1/dev/workspaces/${ws}/file`).set(as()).send({ path, content, baseHash: null }).expect(200);
  const runOf = async (id: string) => (await http.get(`/api/v1/dev/test-runs/${id}`).set(as()).expect(200)).body as Row;
  const finish = (jobId: string, body: Row) => http.post(`/api/v1/agent/jobs/${jobId}/finish`).set(agent(RUNNER.key)).send(body).expect(200);
  /** The files of a snapshot, as the worker receives it. */
  const filesOf = (gz: Buffer) =>
    execFileSync('tar', ['-tzf', '-'], { input: gz })
      .toString()
      .split('\n')
      .filter((x) => x && !x.endsWith('/'))
      .sort();

  /** What the fake coder answers, by the instruction of its task, turn by turn. */
  const scripts: Record<string, (turn: number) => Row> = {};
  const taskOf = (m: { content: string }[]) => /<task>\n([\s\S]*?)\n<\/task>/.exec(String(m[1]?.content))?.[1] ?? '';

  async function device(name: string, kind: string, caps: string[]) {
    const c = (await http.post('/api/v1/devices').set(as()).send({ name, kind }).expect(201)).body;
    const p = (await http.post('/api/v1/agent/pair').send({ pairing: c.pairing, info: { hostname: name } }).expect(200)).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat(caps)).expect(200);
    return { id: c.device.id as string, key: p.token as string };
  }

  beforeAll(async () => {
    await resetDatabase();
    git = await startGitServer(TOKEN);
    await fake.start();
    fake.reply = (body) => {
      const m = body.messages as { role: string; content: string }[];
      const turn = m.filter((x) => x.role === 'assistant').length;
      const s = scripts[taskOf(m)];
      return JSON.stringify(s ? s(turn) : { action: 'finish', summary: 'Không có kịch bản' });
    };
    app = await startApp({ DEV_WORKSPACE_DIR: root, DEV_GIT_ALLOW_PRIVATE_URLS: 'true', AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's37.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;
    const secretRef = (await http.post('/api/v1/secrets').set(as()).send({ name: 'fake.api_key', value: 'sk-fake-key-37' }).expect(201)).body.reference;
    providerA = (
      await http
        .post('/api/v1/ai/providers')
        .set(as())
        .send({ name: 'A', kind: 'openai', baseUrl: `${fake.baseUrl}/a`, secretRef, defaultModel: 'a-model', inputCostPerMtok: 10, outputCostPerMtok: 30 })
        .expect(201)
    ).body.id;
    await http.post('/api/v1/secrets').set(as()).send({ name: 'github.token', value: TOKEN }).expect(201);
    repoId = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Shop', remoteUrl: `${git.url}/shop.git`, secretName: 'github.token' }).expect(201)).body.id;
    for (let i = 0; i < 100; i++) {
      if ((await http.get(`/api/v1/dev/repos/${repoId}`).set(as()).expect(200)).body.status === 'ready') break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    Object.assign(RUNNER, await device('CODE-01', 'code_runner', ['diagnostics', 'code.run', 'dev.test']));
    // A machine without the code runner kind never gets a test run, whatever it says it can do.
    Object.assign(PC, await device('PC-01', 'staff_pc', ['diagnostics', 'dev.test']));
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await git.close();
    await db.end();
  });

  it('sets up how a repository is tested; only managers may change it', async () => {
    const ws = await workspace('Chưa có cấu hình');
    expect((await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(409)).body.error.code).toBe('DEV_TEST_NO_PROFILE');
    const first = (await http.get(`/api/v1/dev/repos/${repoId}/test-profile`).set(as()).expect(200)).body;
    expect(first.profile).toBeNull();
    expect(first.suggested.steps.length).toBeGreaterThan(0);
    const path = `/api/v1/dev/repos/${repoId}/test-profile`;
    expect((await http.put(path).set(as()).send({ profile: { ...PROFILE, image: 'ubuntu:latest' } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await http.put(path).set(as()).send({ profile: { ...PROFILE, steps: [] } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await http.put(path).set(as()).send({ profile: { ...PROFILE, env: { 'bad name': 'x' } } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    await http.put(path).set(as(memberToken)).send({ profile: PROFILE }).expect(403);
    const saved = (await http.put(path).set(as()).send({ profile: PROFILE }).expect(200)).body;
    expect(saved).toMatchObject({ image: 'node:22', setupNetwork: true, stepMinutes: 15, services: ['postgres'] });
    expect((await http.get(path).set(as()).expect(200)).body.profile.steps).toHaveLength(2);
    const audit = await db`SELECT metadata FROM security.audit_logs WHERE action = 'dev.test_profile_saved'`;
    expect(audit).toHaveLength(1);
  });

  it('runs a snapshot of the workspace on a Code Runner and reads the errors', async () => {
    const ws = await workspace('Sửa giá');
    // Uncommitted changes are part of the snapshot; ignored files are not.
    await put(ws, '.gitignore', 'local.txt\n');
    await put(ws, 'local.txt', 'chỉ ở máy này\n');
    await put(ws, 'src/price.ts', 'export const sale: number = "50";\n');
    // Members cannot run code (no dev.write or infra.code).
    await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as(memberToken)).expect(403);
    // A test run is not a job people can queue by hand.
    expect((await http.post('/api/v1/worker-jobs').set(as()).send({ kind: 'dev.test', input: { runId: ws, profile: PROFILE } }).expect(400)).body.error.code).toBeDefined();

    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    expect(run).toMatchObject({ status: 'queued', taskId: null, profile: { image: 'node:22' } });
    expect(run.treeSha).toMatch(/^[0-9a-f]{40}$/);
    const [job] = await db`SELECT kind, target_kinds, input, timeout_sec FROM infra.worker_jobs WHERE id = ${run.workerJobId}`;
    expect(job).toMatchObject({ kind: 'dev.test', target_kinds: ['code_runner'] });
    expect(job!.input.runId).toBe(run.id);
    expect(job!.timeout_sec).toBe(3 * 15 * 60 + 15 * 60);
    // The workspace itself is not changed by the snapshot.
    expect((await http.get(`/api/v1/dev/workspaces/${ws}/diff`).set(as()).expect(200)).body.files.map((f: Row) => f.path).sort()).toEqual(['.gitignore', 'src/price.ts']);

    expect(await claim(PC.key)).toBeNull();
    const got = (await claim(RUNNER.key))!;
    expect(got).toMatchObject({ id: run.workerJobId, kind: 'dev.test' });
    const archive = await http
      .get(`/api/v1/agent/jobs/${got.id}/workspace`)
      .set(agent(RUNNER.key))
      .buffer(true)
      .parse((res, cb) => {
        const parts: Buffer[] = [];
        res.on('data', (c: Buffer) => parts.push(c));
        res.on('end', () => cb(null, Buffer.concat(parts)));
      })
      .expect(200);
    const files = filesOf(archive.body as Buffer);
    expect(files).toEqual(expect.arrayContaining(['.gitignore', 'README.md', 'src/app.ts', 'src/price.ts']));
    expect(files).not.toContain('local.txt');
    // Only the device running the job gets the files, and only while it runs it.
    await http.get(`/api/v1/agent/jobs/${got.id}/workspace`).set(agent(PC.key)).expect(403);
    await http.get(`/api/v1/agent/jobs/${got.id}/workspace`).expect(401);

    await http.post(`/api/v1/agent/jobs/${got.id}/progress`).set(agent(RUNNER.key)).send({ progress: 40, note: 'Đang chạy: Build' }).expect(200);
    expect(await runOf(run.id)).toMatchObject({ status: 'running', note: 'Đang chạy: Build' });

    await finish(got.id, {
      status: 'completed',
      result: {
        steps: [
          step('Chuẩn bị', 'services', 0, 'PostgreSQL 16 sẵn sàng'),
          step('Cài đặt', 'setup', 0, 'Done in 3s'),
          step('Build', 'step', 2, "\u001b[96msrc/price.ts\u001b[0m:1:27 - error TS2322: Type 'string' is not assignable to type 'number'.\n\nFound 1 error."),
          step('Kiểm thử', 'step', null, '', { skipped: true, durationMs: 0 }),
        ],
      },
    });
    await http.get(`/api/v1/agent/jobs/${got.id}/workspace`).set(agent(RUNNER.key)).expect(403);
    const done = await runOf(run.id);
    expect(done).toMatchObject({ status: 'failed', errorCount: 1, device: 'CODE-01' });
    expect(done.errors[0]).toMatchObject({ step: 'Build', kind: 'compile', file: 'src/price.ts', line: 1, column: 27, code: 'TS2322' });
    expect(done.steps.map((s: Row) => s.name)).toEqual(['Chuẩn bị', 'Cài đặt', 'Build', 'Kiểm thử']);
    expect(done.durationMs).toBe(3600);

    const center = (await http.get('/api/v1/dev/errors').set(as()).expect(200)).body as Row[];
    expect(center).toHaveLength(1);
    expect(center[0]).toMatchObject({ workspaceTitle: 'Sửa giá', repoName: 'Shop', run: { id: run.id, status: 'failed' } });
    const audit = (await db`SELECT action FROM security.audit_logs WHERE action LIKE 'dev.test_%' ORDER BY created_at`).map((r) => r.action);
    expect(audit).toEqual(['dev.test_profile_saved', 'dev.test_started', 'dev.test_finished']);

    // A passing run takes the workspace out of the Error Center.
    const again = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    const j2 = (await claim(RUNNER.key))!;
    expect(j2.id).toBe(again.workerJobId);
    await finish(j2.id, { status: 'completed', result: { steps: [step('Chuẩn bị', 'services', 0), step('Build', 'step', 0), step('Kiểm thử', 'step', 0)] } });
    expect((await runOf(again.id)).status).toBe('passed');
    expect((await http.get('/api/v1/dev/errors').set(as()).expect(200)).body).toHaveLength(0);
    expect((await http.get(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(200)).body.map((r: Row) => r.status)).toEqual(['passed', 'failed']);
  });

  it('tells a run that could not start from a failing test, and can be stopped', async () => {
    const ws = await workspace('Dịch vụ lỗi');
    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    const j = (await claim(RUNNER.key))!;
    await finish(j.id, { status: 'completed', result: { steps: [step('Chuẩn bị', 'services', 1, 'Không tải được ảnh Docker node:22')] } });
    const r = await runOf(run.id);
    expect(r.status).toBe('error');
    expect(r.errors[0]).toMatchObject({ step: 'Chuẩn bị', kind: 'other', code: 'EXIT_1' });

    const second = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    const stopped = (await http.post(`/api/v1/dev/test-runs/${second.id}/cancel`).set(as()).expect(200)).body;
    expect(stopped.status).toBe('cancelled');
    const [job] = await db`SELECT status FROM infra.worker_jobs WHERE id = ${second.workerJobId}`;
    expect(job!.status).toBe('cancelled');
    expect(await claim(RUNNER.key)).toBeNull();
    expect((await http.post(`/api/v1/dev/test-runs/${second.id}/cancel`).set(as()).expect(409)).body.error.code).toBe('DEV_TEST_FINISHED');
  });

  it('needs the right to run code (infra.code)', async () => {
    const ws = await workspace('Không có quyền');
    await db`DELETE FROM identity.role_permissions WHERE permission_key = 'infra.code'`;
    try {
      expect((await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(403)).body.error.code).toBe('PERMISSION_DENIED');
      // A coding task started now may not run the tests either.
      const t = (await http.post(`/api/v1/dev/workspaces/${ws}/tasks`).set(as()).send({ instruction: 'không test', coder: { providerId: providerA } }).expect(201)).body;
      expect(t.canTest).toBe(false);
      await http.post(`/api/v1/dev/tasks/${t.id}/cancel`).set(as()).expect(200);
    } finally {
      await db`
        INSERT INTO identity.role_permissions (tenant_id, role_id, permission_key)
        SELECT tenant_id, id, 'infra.code' FROM identity.roles WHERE builtin AND key IN ('owner', 'administrator')
        ON CONFLICT DO NOTHING`;
    }
  });

  it('lets the coding AI run the tests, fix the errors and run them again', async () => {
    const ws = await workspace('AI sửa lỗi');
    scripts['sửa lỗi build'] = (turn) =>
      [
        { action: 'test', thought: 'Chạy kiểm thử trước' },
        { action: 'write', path: 'src/fix.ts', content: 'export const ok = 1;\n' },
        { action: 'test', thought: 'Chạy lại' },
        { action: 'finish', summary: 'Đã sửa, kiểm thử đạt' },
      ][turn] ?? { action: 'finish', summary: 'Xong' };
    const t = (await http.post(`/api/v1/dev/workspaces/${ws}/tasks`).set(as()).send({ instruction: 'sửa lỗi build', coder: { providerId: providerA } }).expect(201))
      .body as Row;
    expect(t.canTest).toBe(true);

    // Play the Code Runner: the first run fails, the second passes.
    const results = [
      [step('Chuẩn bị', 'services', 0), step('Build', 'step', 1, "src/app.ts(2,7): error TS2304: Cannot find name 'x'.")],
      [step('Chuẩn bị', 'services', 0), step('Build', 'step', 0), step('Kiểm thử', 'step', 0)],
    ];
    const seen: string[][] = [];
    for (const r of results) {
      let j: Row | null = null;
      for (let i = 0; i < 200 && !j; i++) {
        j = await claim(RUNNER.key);
        if (!j) await new Promise((ok) => setTimeout(ok, 50));
      }
      expect(j).not.toBeNull();
      const gz = await http
        .get(`/api/v1/agent/jobs/${j!.id}/workspace`)
        .set(agent(RUNNER.key))
        .buffer(true)
        .parse((res, cb) => {
          const parts: Buffer[] = [];
          res.on('data', (c: Buffer) => parts.push(c));
          res.on('end', () => cb(null, Buffer.concat(parts)));
        })
        .expect(200);
      seen.push(filesOf(gz.body as Buffer));
      await finish(j!.id, { status: 'completed', result: { steps: r } });
    }
    // The second run saw the AI's change.
    expect(seen[0]).not.toContain('src/fix.ts');
    expect(seen[1]).toContain('src/fix.ts');

    let done: Row = {};
    for (let i = 0; i < 300; i++) {
      done = (await http.get(`/api/v1/dev/tasks/${t.id}`).set(as()).expect(200)).body;
      if (!['queued', 'running'].includes(done.status)) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    expect(done.status).toBe('completed');
    const tests = done.steps.filter((s: Row) => s.action === 'test');
    expect(tests.map((s: Row) => s.ok)).toEqual([false, true]);
    expect(tests[0].observation).toContain('Kết quả kiểm thử: failed');
    expect(tests[0].observation).toContain("src/app.ts:2:7 TS2304 Cannot find name 'x'.");
    expect(tests[1].observation).toContain('Kết quả kiểm thử: passed');
    const runs = (await http.get(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(200)).body as Row[];
    expect(runs.map((r) => [r.status, r.taskId])).toEqual([
      ['passed', t.id],
      ['failed', t.id],
    ]);
    // The AI was told it can test.
    const sys = fake.requests.find((r) => taskOf(r.body?.messages ?? []) === 'sửa lỗi build')!.body.messages[0].content as string;
    expect(sys).toContain('"action": "test"');
  });

  it('refuses the test action when the task may not run the tests', async () => {
    await http.put(`/api/v1/dev/repos/${repoId}/test-profile`).set(as()).send({ profile: null }).expect(200);
    const ws = await workspace('Không cấu hình');
    scripts['thử test'] = (turn) => (turn === 0 ? { action: 'test' } : { action: 'finish', summary: 'Không chạy được kiểm thử' });
    const t = (await http.post(`/api/v1/dev/workspaces/${ws}/tasks`).set(as()).send({ instruction: 'thử test', coder: { providerId: providerA } }).expect(201)).body as Row;
    expect(t.canTest).toBe(false);
    let done: Row = {};
    for (let i = 0; i < 200; i++) {
      done = (await http.get(`/api/v1/dev/tasks/${t.id}`).set(as()).expect(200)).body;
      if (!['queued', 'running'].includes(done.status)) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    expect(done.status).toBe('completed');
    expect(done.steps[0]).toMatchObject({ action: 'test', ok: false });
    expect(done.steps[0].observation).toContain('không được chạy kiểm thử');
    const sys = fake.requests.find((r) => taskOf(r.body?.messages ?? []) === 'thử test')!.body.messages[0].content as string;
    expect(sys).not.toContain('"action": "test"');
    expect((await db`SELECT count(*)::int AS n FROM dev.test_runs WHERE workspace_id = ${ws}`)[0]!.n).toBe(0);
  });
});
