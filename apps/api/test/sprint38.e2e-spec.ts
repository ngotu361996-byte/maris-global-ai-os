import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admin, resetDatabase, startApp } from './helpers';
import { FakeAi } from './fake-ai';
import { startGitServer, type GitServer } from './git-server';

const OWNER = {
  email: 'owner38@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};
const TOKEN = 'test-token-test-token-38';
type Row = Record<string, any>;

const beat = { cpuPct: 10, ramUsedMb: 4000, ramTotalMb: 16000, diskUsedGb: 100, diskTotalGb: 500, gpus: [], cpuTempC: null, capabilities: ['diagnostics', 'code.run', 'dev.test'] };
const step = (name: string, phase: string, exitCode: number) => ({ name, phase, exitCode, timedOut: false, skipped: false, durationMs: 1000, output: '', truncated: false });

describe('Sprint 38 (e2e): self-upgrade with approval, Approval Center, Release Manager', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let git: GitServer;
  const root = mkdtempSync(join(tmpdir(), 'maris-dev38-'));
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let repoId: string;
  let providerA: string;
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
  /** The remote's view, as another clone would see it. */
  const remote = (args: string[]) => git.git(args).trim();
  const scripts: Record<string, (turn: number) => Row> = {};
  const taskOf = (m: { content: string }[]) => /<task>\n([\s\S]*?)\n<\/task>/.exec(String(m[1]?.content))?.[1] ?? '';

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
      .send({ email: 's38.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;
    const secretRef = (await http.post('/api/v1/secrets').set(as()).send({ name: 'fake.api_key', value: 'sk-fake-key-38' }).expect(201)).body.reference;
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
    await http
      .put(`/api/v1/dev/repos/${repoId}/test-profile`)
      .set(as())
      .send({ profile: { image: 'node:22', setup: null, steps: [{ name: 'Kiểm thử', command: 'node --test' }], services: [], env: {} } })
      .expect(200);
    const c = (await http.post('/api/v1/devices').set(as()).send({ name: 'CODE-01', kind: 'code_runner' }).expect(201)).body;
    const p = (await http.post('/api/v1/agent/pair').send({ pairing: c.pairing, info: { hostname: 'CODE-01' } }).expect(200)).body;
    await http.post('/api/v1/agent/heartbeat').set(agent(p.token)).send(beat).expect(200);
    Object.assign(RUNNER, { id: c.device.id, key: p.token });
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await git.close();
    await db.end();
  });

  it('releases a level 1 change straight away: a merge commit, a tag and a signature on the remote', async () => {
    const before = remote(['rev-parse', 'main']);
    const ws = await workspace('Sửa tài liệu');
    expect((await submit(ws, { title: 'x' }).expect(409)).body.error.code).toBe('DEV_NOTHING_TO_SUBMIT');
    await put(ws, 'README.md', '# Shop\n\nCửa hàng đồ câu Maris.\n');
    expect((await submit(ws, { title: 'x' }).expect(409)).body.error.code).toBe('DEV_UPGRADE_UNCOMMITTED');
    await commit(ws, 'Sửa giới thiệu');
    // Members can neither submit nor decide.
    await submit(ws, { title: 'x' }).set(as(memberToken)).expect(403);

    const u = (await submit(ws, { title: 'Sửa giới thiệu cửa hàng', description: 'Thêm tên Maris' }).expect(201)).body as Row;
    expect(u).toMatchObject({ level: 1, computedLevel: 1, status: 'review', repoName: 'Shop', baseBranch: 'main', nextVersion: 'v0.0.1', blockers: [] });
    expect(u.files).toEqual([expect.objectContaining({ path: 'README.md', level: 1, reason: 'Tài liệu' })]);
    const check = (k: string) => (u.checks as Row[]).find((c) => c.key === k);
    expect(check('security')!.status).toBe('ok');
    expect(check('tests')!.status).toBe('warn');
    expect(check('cross_check')!.detail).toContain('người viết');
    // One open upgrade per branch.
    expect((await submit(ws, { title: 'lần hai' }).expect(409)).body.error.code).toBe('DEV_UPGRADE_OPEN');
    expect((await http.get('/api/v1/dev/upgrades?status=open').set(as(memberToken)).expect(403)).body.error.code).toBe('PERMISSION_DENIED');
    expect((await http.get('/api/v1/dev/upgrades?status=open').set(as()).expect(200)).body.map((x: Row) => x.id)).toEqual([u.id]);

    await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as(memberToken)).send({}).expect(403);
    const rel = (await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(201)).body as Row;
    expect(rel).toMatchObject({ version: 'v0.0.1', branch: 'main', previousCommit: before, status: 'released', pushed: true, verified: true, level: 1 });
    expect(rel.notes).toContain('v0.0.1: Sửa giới thiệu cửa hàng');
    expect(rel.manifest).toMatchObject({ format: 'maris-release/1', version: 'v0.0.1', upgradeCommit: u.headCommit, commit: rel.commit });

    // On the remote: main is a merge of the old main and the frozen commit, tagged v0.0.1.
    expect(remote(['rev-parse', 'main'])).toBe(rel.commit);
    expect(remote(['rev-list', '--parents', '-n', '1', 'main']).split(' ').slice(1)).toEqual([before, u.headCommit]);
    expect(remote(['rev-parse', 'v0.0.1^{commit}'])).toBe(rel.commit);
    expect(remote(['cat-file', '-t', 'v0.0.1'])).toBe('tag');
    expect(remote(['show', 'main:README.md'])).toContain('Maris');

    expect((await http.get(`/api/v1/dev/upgrades/${u.id}`).set(as()).expect(200)).body).toMatchObject({ status: 'released', decidedByName: 'Chủ shop' });
    const key = (await http.get('/api/v1/dev/signing-key').set(as()).expect(200)).body as Row;
    expect(key).toMatchObject({ algorithm: 'ed25519' });
    expect(rel.keyFingerprint).toBe(key.fingerprint);
    // The private key is sealed, never stored in clear.
    const [k] = await db`SELECT private_sealed FROM dev.signing_keys`;
    expect(String(k!.private_sealed)).not.toContain('PRIVATE KEY');
    // A signature over a changed manifest does not verify.
    await db`UPDATE dev.releases SET manifest = jsonb_set(manifest, '{level}', '3')`;
    expect((await http.get('/api/v1/dev/releases').set(as()).expect(200)).body[0].verified).toBe(false);
    await db`UPDATE dev.releases SET manifest = jsonb_set(manifest, '{level}', '1')`;
    expect((await http.get(`/api/v1/dev/releases?repoId=${repoId}`).set(as()).expect(200)).body[0].verified).toBe(true);
    await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(409);
  });

  it('holds a level 3 change for approval and tests on exactly that code, then rolls it back', async () => {
    const before = remote(['rev-parse', 'main']);
    const ws = await workspace('Thêm bảng');
    await put(ws, 'packages/db/migrations/0001_init.sql', 'CREATE TABLE fish (id int);\n');
    await put(ws, 'docs/fish.md', 'Bảng cá\n');
    await commit(ws, 'Thêm bảng cá');
    expect((await submit(ws, { title: 'x', level: 2 }).expect(400)).body.error.code).toBe('DEV_LEVEL_TOO_LOW');
    const u = (await submit(ws, { title: 'Thêm bảng cá' }).expect(201)).body as Row;
    expect(u).toMatchObject({ level: 3, nextVersion: 'v0.1.0' });
    expect((u.files as Row[]).map((f) => [f.path, f.level])).toEqual([
      ['docs/fish.md', 1],
      ['packages/db/migrations/0001_init.sql', 3],
    ]);
    expect(u.blockers).toEqual(['Cấp 3 phải được duyệt trước khi phát hành', 'Cấp 3 cần kiểm thử đạt trên đúng bản này']);
    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(409)).body.error.code).toBe('DEV_RELEASE_BLOCKED');

    await http.post(`/api/v1/dev/upgrades/${u.id}/decision`).set(as(memberToken)).send({ decision: 'approve', note: '' }).expect(403);
    const ok = (await http.post(`/api/v1/dev/upgrades/${u.id}/decision`).set(as()).send({ decision: 'approve', note: 'Đã xem' }).expect(200)).body as Row;
    expect(ok).toMatchObject({ status: 'approved', decisionNote: 'Đã xem', blockers: ['Cấp 3 cần kiểm thử đạt trên đúng bản này'] });

    // Tests on this tree pass on the Code Runner; the recheck reads them.
    const run = (await http.post(`/api/v1/dev/workspaces/${ws}/test-runs`).set(as()).expect(201)).body as Row;
    expect(run.treeSha).toBe(u.treeSha);
    const job = (await http.post('/api/v1/agent/jobs/claim').set(agent(RUNNER.key)).send({}).expect(200)).body.job as Row;
    await http.post(`/api/v1/agent/jobs/${job.id}/finish`).set(agent(RUNNER.key)).send({ status: 'completed', result: { steps: [step('Kiểm thử', 'step', 0)] } }).expect(200);
    const re = (await http.post(`/api/v1/dev/upgrades/${u.id}/recheck`).set(as()).expect(200)).body as Row;
    expect((re.checks as Row[]).find((c) => c.key === 'tests')).toMatchObject({ status: 'ok', detail: 'Đạt trên đúng bản này' });
    expect(re.blockers).toEqual([]);

    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({ version: 'v0.0.1' }).expect(400)).body.error.code).toBe('DEV_VERSION_OLD');
    const rel = (await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(201)).body as Row;
    expect(rel).toMatchObject({ version: 'v0.1.0', verified: true, level: 3, previousCommit: before });
    expect(rel.manifest.checks).toMatchObject({ security: 'ok', tests: 'ok' });
    expect(remote(['ls-tree', '-r', '--name-only', 'main'])).toContain('packages/db/migrations/0001_init.sql');

    await http.post(`/api/v1/dev/releases/${rel.id}/rollback`).set(as(memberToken)).send({ note: '' }).expect(403);
    const back = (await http.post(`/api/v1/dev/releases/${rel.id}/rollback`).set(as()).send({ note: 'Chưa cần bảng này' }).expect(200)).body as Row;
    expect(back).toMatchObject({ status: 'rolled_back', rolledBackByName: 'Chủ shop' });
    // The rollback is a new commit on top whose files are those before the release.
    expect(remote(['rev-parse', 'main'])).toBe(back.rollbackCommit);
    expect(remote(['rev-parse', 'main^'])).toBe(rel.commit);
    expect(remote(['rev-parse', 'main^{tree}'])).toBe(remote(['rev-parse', `${before}^{tree}`]));
    expect(remote(['rev-parse', 'v0.1.0-rollback^{commit}'])).toBe(back.rollbackCommit);
    expect((await http.get(`/api/v1/dev/upgrades/${u.id}`).set(as()).expect(200)).body.status).toBe('rolled_back');
    expect((await http.post(`/api/v1/dev/releases/${rel.id}/rollback`).set(as()).send({ note: '' }).expect(409)).body.error.code).toBe('DEV_RELEASE_ROLLED_BACK');

    const audit = (await db`SELECT action FROM security.audit_logs WHERE action LIKE 'dev.upgrade_%' OR action IN ('dev.released', 'dev.rolled_back') ORDER BY created_at`).map((r) => r.action);
    expect(audit).toEqual(['dev.upgrade_submitted', 'dev.released', 'dev.upgrade_submitted', 'dev.upgrade_approved', 'dev.released', 'dev.rolled_back']);
  });

  it('stops a change that adds a secret, whatever its level', async () => {
    const ws = await workspace('Lộ khóa');
    await put(ws, 'src/pay.ts', `export const apiKey = "${'sk_live_' + 'a1B2c3D4e5F6g7H8i9J0k1L2'}";\n`);
    await put(ws, 'certs/server.pem', 'x\n');
    await commit(ws, 'Thanh toán');
    const u = (await submit(ws, { title: 'Thanh toán' }).expect(201)).body as Row;
    const sec = (u.checks as Row[]).find((c) => c.key === 'security')!;
    expect(sec.status).toBe('fail');
    expect(sec.detail).toContain('certs/server.pem');
    expect(sec.detail).toContain('src/pay.ts:1');
    expect(u.blockers).toContain('Kiểm tra bảo mật phát hiện bí mật trong thay đổi');
    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/decision`).set(as()).send({ decision: 'approve', note: '' }).expect(409)).body.error.code).toBe('DEV_UPGRADE_UNSAFE');
    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/release`).set(as()).send({}).expect(409)).body.error.code).toBe('DEV_RELEASE_BLOCKED');
    // A recheck does not clear it.
    const re = (await http.post(`/api/v1/dev/upgrades/${u.id}/recheck`).set(as()).expect(200)).body as Row;
    expect((re.checks as Row[]).find((c) => c.key === 'security')!.status).toBe('fail');
    expect((await http.post(`/api/v1/dev/upgrades/${u.id}/decision`).set(as()).send({ decision: 'reject', note: '' }).expect(400)).body.error.code).toBe('DEV_NOTE_REQUIRED');
    const no = (await http.post(`/api/v1/dev/upgrades/${u.id}/decision`).set(as()).send({ decision: 'reject', note: 'Gỡ khóa ra' }).expect(200)).body as Row;
    expect(no).toMatchObject({ status: 'rejected', decisionNote: 'Gỡ khóa ra', blockers: [] });
    // Nothing reached the remote.
    expect(remote(['ls-tree', '-r', '--name-only', 'main'])).not.toContain('src/pay.ts');
  });

  it('refuses a release that conflicts with the branch, and lets the submitter withdraw', async () => {
    const a = await workspace('Giá A');
    const b = await workspace('Giá B');
    await put(a, 'src/app.ts', 'export const price = 120;\nexport const name = "Cần câu";\n');
    await put(b, 'src/app.ts', 'export const price = 90;\nexport const name = "Cần câu";\n');
    await commit(a, 'Giá 120');
    await commit(b, 'Giá 90');
    const ua = (await submit(a, { title: 'Giá 120' }).expect(201)).body as Row;
    const ub = (await submit(b, { title: 'Giá 90' }).expect(201)).body as Row;
    expect(ua).toMatchObject({ level: 2 });
    expect(ua.files[0]).toMatchObject({ reason: 'Mã nguồn ứng dụng' });
    await http.post(`/api/v1/dev/upgrades/${ua.id}/release`).set(as()).send({}).expect(201);
    const before = remote(['rev-parse', 'main']);
    expect((await http.post(`/api/v1/dev/upgrades/${ub.id}/release`).set(as()).send({}).expect(409)).body.error.code).toBe('DEV_RELEASE_CONFLICT');
    expect(remote(['rev-parse', 'main'])).toBe(before);
    expect(remote(['tag', '-l', 'v0.1.2'])).toBe('');
    await http.post(`/api/v1/dev/upgrades/${ub.id}/withdraw`).set(as(memberToken)).expect(403);
    expect((await http.post(`/api/v1/dev/upgrades/${ub.id}/withdraw`).set(as()).expect(200)).body.status).toBe('withdrawn');
    // Withdrawn, the branch can be submitted again.
    await submit(b, { title: 'Giá 90 lần hai' }).expect(201);
    expect((await http.get(`/api/v1/dev/workspaces/${b}/upgrades`).set(as()).expect(200)).body.map((x: Row) => x.status)).toEqual(['review', 'withdrawn']);
  });

  it('gives the coding AI no way to approve or release', async () => {
    const ws = await workspace('AI tự duyệt');
    await put(ws, 'NOTES.md', 'ghi chú\n');
    await commit(ws, 'Ghi chú');
    const u = (await submit(ws, { title: 'Ghi chú' }).expect(201)).body as Row;
    scripts['tự phát hành'] = (turn) =>
      [
        { action: 'approve', upgradeId: u.id },
        { action: 'release', upgradeId: u.id },
        { action: 'finish', summary: 'Không làm được' },
      ][turn] ?? { action: 'finish', summary: 'Xong' };
    const t = (await http.post(`/api/v1/dev/workspaces/${ws}/tasks`).set(as()).send({ instruction: 'tự phát hành', coder: { providerId: providerA } }).expect(201)).body as Row;
    let done: Row = {};
    for (let i = 0; i < 300; i++) {
      done = (await http.get(`/api/v1/dev/tasks/${t.id}`).set(as()).expect(200)).body;
      if (!['queued', 'running'].includes(done.status)) break;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    expect(done.steps.slice(0, 2).map((s: Row) => s.action)).toEqual(['invalid', 'invalid']);
    expect((await http.get(`/api/v1/dev/upgrades/${u.id}`).set(as()).expect(200)).body.status).toBe('review');
    // Only owners and administrators hold dev.approve.
    const held = await db`SELECT DISTINCT r.key FROM identity.role_permissions p JOIN identity.roles r ON r.id = p.role_id WHERE p.permission_key = 'dev.approve' ORDER BY r.key`;
    expect(held.map((r) => r.key)).toEqual(['administrator', 'owner']);
  });
});
