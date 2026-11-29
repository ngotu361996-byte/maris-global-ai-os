import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admin, resetDatabase, startApp } from './helpers';
import { startGitServer, type GitServer } from './git-server';

const OWNER = {
  email: 'owner35@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};
const TOKEN = 'test-token-test-token-35';

describe('Sprint 35 (e2e): repositories and the Git Manager', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let managerToken: string;
  let git: GitServer;
  const root = mkdtempSync(join(tmpdir(), 'maris-dev-'));
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  type Row = Record<string, any>;
  let repoId: string;
  let wsId: string;

  const waitReady = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const r = (await http.get(`/api/v1/dev/repos/${id}`).set(as()).expect(200)).body as Row;
      if (r.status !== 'cloning') return r;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw new Error('clone did not finish');
  };

  beforeAll(async () => {
    await resetDatabase();
    git = await startGitServer(TOKEN);
    app = await startApp({ DEV_WORKSPACE_DIR: root, DEV_GIT_ALLOW_PRIVATE_URLS: 'true' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body;
    tenantId = me.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const join2 = async (key: string) => {
      const inv = await http
        .post('/api/v1/tenants/current/invitations')
        .set(as())
        .send({ email: `s35.${key}@example.com`, roleId: roles.find((r) => r.key === key)!.id })
        .expect(201);
      return (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: key }).expect(200)).body
        .token as string;
    };
    memberToken = await join2('member');
    managerToken = await join2('manager');
  });

  afterAll(async () => {
    await app.close();
    await git.close();
    await db.end();
  });

  it('keeps the studio to the owner and administrators', async () => {
    await http.get('/api/v1/dev/repos').set(as(memberToken)).expect(403);
    await http.get('/api/v1/dev/repos').set(as(managerToken)).expect(403);
    await http.get('/api/v1/dev/repos').set(as()).expect(200);
  });

  it('refuses remotes with an account in the address, other protocols and missing secrets', async () => {
    const bad = async (remoteUrl: string, code: string, extra: Row = {}) =>
      expect((await http.post('/api/v1/dev/repos').set(as()).send({ name: 'x', remoteUrl, ...extra })).body.error.code).toBe(code);
    await bad(`http://u:${TOKEN}@127.0.0.1/shop.git`, 'DEV_REMOTE_INVALID');
    await bad('ftp://example.com/shop.git', 'DEV_REMOTE_INVALID');
    await bad(`${git.url}/shop.git`, 'SECRET_NOT_FOUND', { secretName: 'github.token' });
    await http.post('/api/v1/dev/repos').set(as()).send({ name: 'x', secretName: 'github.token' }).expect(400);
  });

  it('records a failed clone without the token', async () => {
    await http.post('/api/v1/secrets').set(as()).send({ name: 'git.wrong', value: 'wrong-wrong-wrong' }).expect(201);
    const r = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Sai', remoteUrl: `${git.url}/shop.git`, secretName: 'git.wrong' }).expect(201)).body;
    const done = await waitReady(r.id);
    expect(done.status).toBe('failed');
    expect(done.error).not.toContain('wrong-wrong-wrong');
    await http.delete(`/api/v1/dev/repos/${r.id}`).set(as()).expect(204);
  });

  it('clones a private repository with a token from the vault', async () => {
    await http.post('/api/v1/secrets').set(as()).send({ name: 'github.token', value: TOKEN }).expect(201);
    const r = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Shop', remoteUrl: `${git.url}/shop.git`, secretName: 'github.token' }).expect(201))
      .body;
    expect(r.status).toBe('cloning');
    repoId = r.id;
    const done = await waitReady(repoId);
    expect(done).toMatchObject({ status: 'ready', defaultBranch: 'main', error: null });
    expect([...done.branches].sort()).toEqual(['feature', 'main']);
    expect(git.requests.every((x) => x.auth)).toBe(true);
    await http.post('/api/v1/dev/repos').set(as()).send({ name: 'shop' }).expect(409);
    const list = (await http.get('/api/v1/dev/repos').set(as()).expect(200)).body as Row[];
    expect(list.map((x) => x.name)).toEqual(['Shop']);
  });

  it('edits files only inside a workspace on its own branch', async () => {
    await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as(memberToken)).send({ title: 'x' }).expect(403);
    await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title: 'x', base: 'nope' }).expect(400);
    const w = (await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title: 'Đổi giá cần câu' }).expect(201)).body;
    wsId = w.id;
    expect(w.branch).toMatch(/^maris\/doi-gia-can-cau-[0-9a-f]{8}$/);
    expect(w.baseBranch).toBe('main');
    expect(w.baseCommit).toBe(git.git(['rev-parse', 'main']).trim());

    const tree = (await http.get(`/api/v1/dev/workspaces/${wsId}/tree`).set(as()).expect(200)).body;
    expect(tree.entries.map((e: Row) => `${e.kind}:${e.name}`)).toEqual(['dir:src', 'file:passwd-link', 'file:README.md']);
    // A symbolic link in the repository is a plain file here: it never leads outside.
    expect((await http.get(`/api/v1/dev/workspaces/${wsId}/file?path=passwd-link`).set(as()).expect(200)).body.content).toBe('/etc/passwd');

    for (const p of ['../x', '.git/config', 'src/../../x', 'C:/x'])
      expect((await http.get(`/api/v1/dev/workspaces/${wsId}/file`).query({ path: p }).set(as())).body.error.code).toBe('DEV_PATH_INVALID');
    await http.put(`/api/v1/dev/workspaces/${wsId}/file`).set(as()).send({ path: '.git/hooks/pre-commit', content: 'x', baseHash: null }).expect(400);

    const f = (await http.get(`/api/v1/dev/workspaces/${wsId}/file?path=src/app.ts`).set(as()).expect(200)).body;
    expect(f).toMatchObject({ path: 'src/app.ts', binary: false, tooLarge: false });
    const saved = (
      await http
        .put(`/api/v1/dev/workspaces/${wsId}/file`)
        .set(as())
        .send({ path: 'src/app.ts', content: f.content.replace('100', '120'), baseHash: f.hash })
        .expect(200)
    ).body;
    expect(saved.hash).not.toBe(f.hash);
    // Saving again from the old copy would lose the change in between.
    expect((await http.put(`/api/v1/dev/workspaces/${wsId}/file`).set(as()).send({ path: 'src/app.ts', content: 'x', baseHash: f.hash })).body.error.code).toBe(
      'DEV_FILE_CHANGED',
    );
    await http.put(`/api/v1/dev/workspaces/${wsId}/file`).set(as()).send({ path: 'docs/gia.md', content: 'Giá mới 120\n', baseHash: null }).expect(200);
    await http.put(`/api/v1/dev/workspaces/${wsId}/file`).set(as()).send({ path: 'README.md', content: 'x', baseHash: null }).expect(409);

    const s = (await http.get(`/api/v1/dev/workspaces/${wsId}/search?q=cần câu`).set(as()).expect(200)).body;
    expect(s.hits).toEqual([{ path: 'src/app.ts', line: 2, text: 'export const name = "Cần câu";' }]);
    expect((await http.get(`/api/v1/dev/workspaces/${wsId}/search?q=khong-co-dau`).set(as()).expect(200)).body.hits).toEqual([]);

    const d = (await http.get(`/api/v1/dev/workspaces/${wsId}/diff`).set(as()).expect(200)).body;
    expect(d.files.map((x: Row) => [x.path, x.state, x.additions, x.deletions])).toEqual([
      ['docs/gia.md', 'added', 1, 0],
      ['src/app.ts', 'modified', 1, 1],
    ]);
    expect(d.files[1].patch).toContain('+export const price = 120;');

    const detail = (await http.get(`/api/v1/dev/workspaces/${wsId}`).set(as()).expect(200)).body;
    expect(detail.uncommitted.map((c: Row) => `${c.state}:${c.path}`).sort()).toEqual(['added:docs/gia.md', 'modified:src/app.ts']);
    expect(detail.commits).toEqual([]);
  });

  it('commits as the person and pushes the workspace branch, never the default one', async () => {
    const c = (await http.post(`/api/v1/dev/workspaces/${wsId}/commit`).set(as()).send({ message: 'Đổi giá cần câu thành 120' }).expect(201)).body;
    expect(c).toMatchObject({ message: 'Đổi giá cần câu thành 120', author: 'Chủ shop' });
    expect((await http.post(`/api/v1/dev/workspaces/${wsId}/commit`).set(as()).send({ message: 'again' })).body.error.code).toBe('DEV_NOTHING_TO_COMMIT');
    const detail = (await http.get(`/api/v1/dev/workspaces/${wsId}`).set(as()).expect(200)).body;
    expect(detail.uncommitted).toEqual([]);
    expect(detail.commits.map((x: Row) => x.sha)).toEqual([c.sha]);

    const mainBefore = git.git(['rev-parse', 'main']).trim();
    const p = (await http.post(`/api/v1/dev/workspaces/${wsId}/push`).set(as()).expect(200)).body;
    expect(p).toEqual({ branch: detail.branch, commit: c.sha });
    expect(git.git(['rev-parse', `refs/heads/${detail.branch}`]).trim()).toBe(c.sha);
    expect(git.git(['rev-parse', 'main']).trim()).toBe(mainBefore);
    expect(git.git(['show', `${c.sha}:src/app.ts`])).toContain('price = 120');

    const audit = await db`SELECT action, metadata FROM security.audit_logs WHERE action LIKE 'dev.%' ORDER BY seq`;
    expect(audit.map((a) => a.action)).toEqual([
      'dev.repo_added',
      'dev.repo_removed',
      'dev.repo_added',
      'dev.workspace_created',
      'dev.file_saved',
      'dev.file_saved',
      'dev.committed',
      'dev.pushed',
    ]);
    expect(JSON.stringify(audit)).not.toContain(TOKEN);
    expect(audit.at(-1)!.metadata).toMatchObject({ branch: detail.branch, commit: c.sha });
  });

  it('starts a workspace from another branch and discards it', async () => {
    await http.post(`/api/v1/dev/repos/${repoId}/fetch`).set(as()).expect(200);
    const w = (await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title: 'Thử', base: 'feature' }).expect(201)).body;
    const tree = (await http.get(`/api/v1/dev/workspaces/${w.id}/tree`).set(as()).expect(200)).body;
    expect(tree.entries.map((e: Row) => e.name)).toContain('FEATURE.md');
    await http.post(`/api/v1/dev/workspaces/${w.id}/discard`).set(as()).expect(204);
    expect(existsSync(join(root, tenantId, repoId, 'ws', w.id))).toBe(false);
    expect((await http.get(`/api/v1/dev/workspaces/${w.id}/tree`).set(as())).body.error.code).toBe('DEV_WORKSPACE_CLOSED');
    expect((await http.get(`/api/v1/dev/workspaces/${w.id}`).set(as()).expect(200)).body.status).toBe('discarded');
    const repo = (await http.get(`/api/v1/dev/repos/${repoId}`).set(as()).expect(200)).body;
    expect(repo.workspaces.map((x: Row) => x.status)).toEqual(['discarded', 'open']);
    expect(repo.openWorkspaces).toBe(1);
    expect(((await http.get('/api/v1/dev/repos').set(as()).expect(200)).body as Row[])[0]!.openWorkspaces).toBe(1);
  });

  it('creates a new repository in MARIS that has nothing to push to', async () => {
    const r = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Ứng dụng mới' }).expect(201)).body;
    expect(r).toMatchObject({ status: 'ready', remoteUrl: null, defaultBranch: 'main' });
    expect((await http.get(`/api/v1/dev/repos/${r.id}`).set(as()).expect(200)).body.branches).toEqual(['main']);
    const w = (await http.post(`/api/v1/dev/repos/${r.id}/workspaces`).set(as()).send({ title: 'Bắt đầu' }).expect(201)).body;
    await http.put(`/api/v1/dev/workspaces/${w.id}/file`).set(as()).send({ path: 'index.ts', content: 'console.log(1)\n', baseHash: null }).expect(200);
    await http.post(`/api/v1/dev/workspaces/${w.id}/commit`).set(as()).send({ message: 'Bắt đầu' }).expect(201);
    expect((await http.post(`/api/v1/dev/workspaces/${w.id}/push`).set(as())).body.error.code).toBe('DEV_NO_REMOTE');
    await http.delete(`/api/v1/dev/repos/${r.id}`).set(as()).expect(204);
    expect(existsSync(join(root, tenantId, r.id))).toBe(false);
    expect((await http.get(`/api/v1/dev/workspaces/${w.id}/file?path=index.ts`).set(as())).body.error.code).toBe('DEV_WORKSPACE_CLOSED');
  });

  it('never shows another tenant its repositories', async () => {
    const other = randomUUID();
    const user = randomUUID();
    const repo = randomUUID();
    await db`INSERT INTO identity.tenants (id, name, slug) VALUES (${other}, 'Khác', ${`khac-${other.slice(0, 8)}`})`;
    await db`INSERT INTO identity.users (id, email, display_name, password_hash) VALUES (${user}, 'other35@example.com', 'Khác', 'x')`;
    await db`INSERT INTO dev.repositories (id, tenant_id, name, default_branch, status, created_by) VALUES (${repo}, ${other}, 'Bí mật', 'main', 'ready', ${user})`;
    const list = (await http.get('/api/v1/dev/repos').set(as()).expect(200)).body as Row[];
    expect(list.map((x) => x.name)).toEqual(['Shop']);
    await http.get(`/api/v1/dev/repos/${repo}`).set(as()).expect(404);
  });
});
