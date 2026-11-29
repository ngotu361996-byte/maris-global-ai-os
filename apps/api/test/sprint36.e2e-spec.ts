import type { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import request from 'supertest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admin, REDIS_URL, resetDatabase, startApp } from './helpers';
import { FakeAi } from './fake-ai';
import { startGitServer, type GitServer } from './git-server';

const OWNER = {
  email: 'owner36@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};
const TOKEN = 'test-token-test-token-36';
type Row = Record<string, any>;

/** What the fake coder answers, by a word of the task's instruction, turn by turn. */
type Script = (turn: number, body: any) => string;

describe('Sprint 36 (e2e): Universal Coding Engine', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  const fake = new FakeAi();
  let git: GitServer;
  const root = mkdtempSync(join(tmpdir(), 'maris-dev36-'));
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let repoId: string;
  let providerA: string;
  let providerB: string;
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });

  const scripts: Record<string, Script> = {};
  let review: (turn: number, body: any) => string = () => '{"verdict":"approve","notes":"Ổn"}';
  const act = (a: Row) => JSON.stringify(a);
  /** The instruction inside the <task> fence of a request's first user message. */
  const taskOf = (m: { content: string }[]) => /<task>\n([\s\S]*?)\n<\/task>/.exec(String(m[1]?.content))?.[1] ?? '';
  /** Requests the fake received for one task, coder or reviewer. */
  const requestsFor = (word: string, who: 'coder' | 'reviewer') =>
    fake.requests.filter((r) => {
      const m = r.body?.messages;
      if (!m) return false;
      const isReviewer = String(m[0].content).includes('Bạn là AI kiểm tra chéo');
      return (who === 'reviewer') === isReviewer && taskOf(m) === word;
    });

  const workspace = async (title: string) =>
    (await http.post(`/api/v1/dev/repos/${repoId}/workspaces`).set(as()).send({ title }).expect(201)).body.id as string;
  const start = (ws: string, body: Row, t = token) => http.post(`/api/v1/dev/workspaces/${ws}/tasks`).set(as(t)).send(body);
  const wait = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const t = (await http.get(`/api/v1/dev/tasks/${id}`).set(as()).expect(200)).body as Row;
      if (!['queued', 'running'].includes(t.status)) return t;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error(`task ${id} did not finish`);
  };
  const waitRunning = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const t = (await http.get(`/api/v1/dev/tasks/${id}`).set(as()).expect(200)).body as Row;
      if (t.status === 'running') return t;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    throw new Error(`task ${id} did not start`);
  };

  beforeAll(async () => {
    await resetDatabase();
    git = await startGitServer(TOKEN);
    await fake.start();
    fake.reply = (body) => {
      const m = body.messages as { role: string; content: string }[];
      const turn = m.filter((x) => x.role === 'assistant').length;
      if (String(m[0]!.content).includes('Bạn là AI kiểm tra chéo')) return review(turn, body);
      const key = Object.keys(scripts).find((k) => taskOf(m) === k);
      return key ? scripts[key]!(turn, body) : act({ action: 'finish', summary: 'Không có kịch bản' });
    };
    app = await startApp({ DEV_WORKSPACE_DIR: root, DEV_GIT_ALLOW_PRIVATE_URLS: 'true', AI_ALLOW_PRIVATE_URLS: 'true', AI_RETRY_BASE_MS: '5' });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's36.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)).body
      .token;

    const secretRef = (await http.post('/api/v1/secrets').set(as()).send({ name: 'fake.api_key', value: 'sk-fake-key-36' }).expect(201)).body.reference;
    const add = async (name: string, path: string) =>
      (
        await http
          .post('/api/v1/ai/providers')
          .set(as())
          .send({ name, kind: 'openai', baseUrl: `${fake.baseUrl}/${path}`, secretRef, defaultModel: `${name}-model`, inputCostPerMtok: 10, outputCostPerMtok: 30 })
          .expect(201)
      ).body.id as string;
    providerA = await add('A', 'a');
    providerB = await add('B', 'b');

    await http.post('/api/v1/secrets').set(as()).send({ name: 'github.token', value: TOKEN }).expect(201);
    repoId = (await http.post('/api/v1/dev/repos').set(as()).send({ name: 'Shop', remoteUrl: `${git.url}/shop.git`, secretName: 'github.token' }).expect(201)).body.id;
    for (let i = 0; i < 100; i++) {
      const r = (await http.get(`/api/v1/dev/repos/${repoId}`).set(as()).expect(200)).body;
      if (r.status === 'ready') break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
  });

  beforeEach(async () => {
    fake.modes.a = 'ok';
    fake.modes.b = 'ok';
    const redis = new Redis(REDIS_URL);
    const keys = await redis.keys('ai:cb:*');
    if (keys.length) await redis.del(...keys);
    await redis.quit();
  });

  afterAll(async () => {
    await app.close();
    await fake.stop();
    await git.close();
    await db.end();
  });

  it('lists the AIs to pick and checks who may start what', async () => {
    const ai = (await http.get('/api/v1/dev/ai').set(as()).expect(200)).body as Row[];
    expect(ai.map((x) => x.name).sort()).toEqual(['A', 'B']);
    const ws = await workspace('Kiểm tra quyền');
    await start(ws, { instruction: 'x', coder: { providerId: providerA } }, memberToken).expect(403);
    expect((await start(ws, { instruction: 'x', mode: 'dual', coder: { providerId: providerA } }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await start(ws, { instruction: 'x', mode: 'dual', coder: { providerId: providerA }, reviewer: { providerId: providerA } }).expect(400)).body.error.code).toBe(
      'DEV_REVIEWER_SAME',
    );
    await start(ws, { instruction: 'x', coder: { providerId: providerA }, maxSteps: 101 }).expect(400);
  });

  it('codes through file actions only inside the workspace and logs every step', async () => {
    const ws = await workspace('Tăng giá');
    scripts['Tăng giá cần câu lên 120'] = (turn) =>
      [
        act({ thought: 'Xem kho', action: 'tree', path: '' }),
        act({ action: 'write', path: 'README.md', content: 'ghi bừa' }),
        act({ action: 'read', path: 'README.md' }),
        act({ action: 'write', path: 'README.md', content: '# Shop\n\nCửa hàng đồ câu. Giá mới.\n' }),
        `Tôi sẽ sửa giá:\n\`\`\`json\n${act({ action: 'edit', path: 'src/app.ts', old: 'price = 100', new: 'price = 120' })}\n\`\`\``,
        act({ action: 'write', path: '../../../escape.txt', content: 'x' }),
        act({ action: 'write', path: '.git/config', content: 'x' }),
        act({ action: 'search', query: 'price' }),
        act({ action: 'write', path: 'src/price.test.ts', content: 'test("giá", () => {});\n' }),
        act({ action: 'finish', summary: 'Đổi giá thành 120, thêm kiểm thử.' }),
      ][turn]!;
    const t = (await start(ws, { instruction: 'Tăng giá cần câu lên 120', coder: { providerId: providerA } }).expect(201)).body;
    expect(t).toMatchObject({ status: 'queued', mode: 'single', coder: { providerId: providerA, model: 'A-model', name: 'A' } });
    const done = await wait(t.id);
    expect(done).toMatchObject({ status: 'completed', summary: 'Đổi giá thành 120, thêm kiểm thử.', stepsTaken: 10, errorCode: null });
    expect(done.steps.map((s: Row) => `${s.action}:${s.ok}`)).toEqual([
      'tree:true',
      'write:false',
      'read:true',
      'write:true',
      'edit:true',
      'write:false',
      'write:false',
      'search:true',
      'write:true',
      'finish:true',
    ]);
    expect(done.steps[1].observation).toContain('Đọc file trước khi ghi đè');
    expect(done.steps[5].observation).toContain('DEV_PATH_INVALID');
    expect(existsSync(join(root, '..', 'escape.txt'))).toBe(false);
    expect(done.costUsd).toBeCloseTo(0.25, 5);

    // The coder read the project's README before starting, and saw each result.
    const reqs = requestsFor('Tăng giá cần câu lên 120', 'coder');
    expect(reqs[0]!.body.messages[0].content).toContain('Cửa hàng đồ câu');
    expect(reqs[0]!.body.model).toBe('A-model');
    expect(reqs[8]!.body.messages.at(-1).content).toContain('src/app.ts:1: export const price = 120;');

    const diff = (await http.get(`/api/v1/dev/workspaces/${ws}/diff`).set(as()).expect(200)).body;
    expect(diff.files.map((f: Row) => f.path).sort()).toEqual(['README.md', 'src/app.ts', 'src/price.test.ts']);
    // Nothing was committed: people review and commit.
    const w = (await http.get(`/api/v1/dev/workspaces/${ws}`).set(as()).expect(200)).body;
    expect(w.commits).toEqual([]);

    const calls = await db`SELECT count(*)::int AS n FROM ai.provider_calls WHERE dev_task_id = ${t.id}`;
    expect(calls[0]!.n).toBe(10);
    const audit = await db`SELECT action, metadata FROM security.audit_logs WHERE tenant_id = ${tenantId} AND (target_id = ${t.id} OR metadata->>'taskId' = ${t.id}) ORDER BY created_at`;
    expect(audit.map((a) => a.action)).toEqual(['dev.task_created', 'dev.file_saved', 'dev.file_saved', 'dev.file_saved', 'dev.task_finished']);
  });

  it('keeps people and other AIs out of a workspace while an AI works in it', async () => {
    const ws = await workspace('Khóa');
    fake.modes.a = 'slow';
    const t = (await start(ws, { instruction: 'Việc chậm', coder: { providerId: providerA } }).expect(201)).body;
    await waitRunning(t.id);
    const f = (await http.get(`/api/v1/dev/workspaces/${ws}/file?path=README.md`).set(as()).expect(200)).body;
    const blocked = await http.put(`/api/v1/dev/workspaces/${ws}/file`).set(as()).send({ path: 'README.md', content: 'người sửa', baseHash: f.hash }).expect(409);
    expect(blocked.body.error.code).toBe('DEV_TASK_RUNNING');
    await http.post(`/api/v1/dev/workspaces/${ws}/commit`).set(as()).send({ message: 'x' }).expect(409);
    await http.post(`/api/v1/dev/workspaces/${ws}/discard`).set(as()).expect(409);
    await http.delete(`/api/v1/dev/repos/${repoId}`).set(as()).expect(409);
    expect((await start(ws, { instruction: 'Việc khác', coder: { providerId: providerB } }).expect(409)).body.error.code).toBe('DEV_TASK_RUNNING');
    // Another workspace of the same repository is free: parallel AIs get their own worktrees.
    scripts['Song song'] = () => act({ action: 'finish', summary: 'xong' });
    const other = await workspace('Song song');
    const t2 = (await start(other, { instruction: 'Song song', coder: { providerId: providerB } }).expect(201)).body;
    expect((await wait(t2.id)).status).toBe('completed');

    await http.post(`/api/v1/dev/tasks/${t.id}/cancel`).set(as(memberToken)).expect(403);
    const c = (await http.post(`/api/v1/dev/tasks/${t.id}/cancel`).set(as()).expect(200)).body;
    expect(c.status).toBe('cancelled');
    await http.post(`/api/v1/dev/tasks/${t.id}/cancel`).set(as()).expect(409);
    await http.put(`/api/v1/dev/workspaces/${ws}/file`).set(as()).send({ path: 'README.md', content: 'người sửa', baseHash: f.hash }).expect(200);
    expect((await wait(t.id)).status).toBe('cancelled');
  });

  it('lets a second AI check the change and send it back', async () => {
    const ws = await workspace('Kiểm tra chéo');
    scripts['Đổi tên cần câu'] = (turn) =>
      [
        act({ action: 'edit', path: 'src/app.ts', old: '"Cần câu"', new: '"Cần câu Maris"' }),
        act({ action: 'finish', summary: 'Đổi tên.' }),
        act({ action: 'edit', path: 'src/app.ts', old: 'price = 100', new: 'price = 100; // giữ giá' }),
        act({ action: 'finish', summary: 'Đổi tên và ghi chú giá.' }),
      ][turn]!;
    review = () => {
      const n = requestsFor('Đổi tên cần câu', 'reviewer').length;
      return n === 1 ? act({ verdict: 'changes', notes: 'Thiếu ghi chú về giá ở src/app.ts' }) : act({ verdict: 'approve', notes: 'Ổn' });
    };
    const t = (
      await start(ws, { instruction: 'Đổi tên cần câu', mode: 'dual', coder: { providerId: providerA }, reviewer: { providerId: providerB } }).expect(201)
    ).body;
    const done = await wait(t.id);
    expect(done).toMatchObject({ status: 'completed', rounds: 2, summary: 'Đổi tên và ghi chú giá.', review: { verdict: 'approve' } });
    expect(done.steps.map((s: Row) => `${s.role}:${s.action}`)).toEqual([
      'coder:edit',
      'coder:finish',
      'reviewer:review',
      'coder:edit',
      'coder:finish',
      'reviewer:review',
    ]);
    // The reviewer saw the diff; the coder got the reviewer's notes in its next turn.
    expect(requestsFor('Đổi tên cần câu', 'reviewer').map((r) => r.body.model)).toEqual(['B-model', 'B-model']);
    expect(requestsFor('Đổi tên cần câu', 'reviewer')[0]!.body.messages[1].content).toContain('+export const name = "Cần câu Maris";');
    const third = requestsFor('Đổi tên cần câu', 'coder')[2]!.body.messages;
    expect(third.at(-1).content).toContain('Thiếu ghi chú về giá');
    review = () => '{"verdict":"approve","notes":"Ổn"}';
  });

  it('stops on bad replies, the step limit and the cost limit, keeping the work', async () => {
    const ws = await workspace('Giới hạn');
    scripts['Trả lời linh tinh'] = () => 'Xin chào, tôi là AI';
    let t = (await start(ws, { instruction: 'Trả lời linh tinh', coder: { providerId: providerA } }).expect(201)).body;
    let done = await wait(t.id);
    expect(done).toMatchObject({ status: 'failed', errorCode: 'DEV_TASK_BAD_REPLY', stepsTaken: 3 });
    expect(done.steps.every((s: Row) => s.action === 'invalid')).toBe(true);

    scripts['Làm mãi không xong'] = scripts['Làm mãi không xong lần nữa'] = (turn) =>
      turn === 0 ? act({ action: 'write', path: 'docs/plan.md', content: 'Kế hoạch\n' }) : act({ action: 'tree', path: 'docs' });
    t = (await start(ws, { instruction: 'Làm mãi không xong', coder: { providerId: providerA }, maxSteps: 3 }).expect(201)).body;
    done = await wait(t.id);
    expect(done).toMatchObject({ status: 'failed', errorCode: 'DEV_TASK_STEP_LIMIT', stepsTaken: 3 });

    t = (await start(ws, { instruction: 'Làm mãi không xong lần nữa', coder: { providerId: providerA }, maxCostUsd: 0.05 }).expect(201)).body;
    done = await wait(t.id);
    expect(done).toMatchObject({ status: 'failed', errorCode: 'DEV_TASK_BUDGET', stepsTaken: 2 });
    const diff = (await http.get(`/api/v1/dev/workspaces/${ws}/diff`).set(as()).expect(200)).body;
    expect(diff.files.map((f: Row) => f.path)).toEqual(['docs/plan.md']);
  });

  it('carries on unfinished work with another AI, keeping the context', async () => {
    const ws = await workspace('Làm tiếp');
    scripts['Viết tài liệu giao hàng'] = (turn) =>
      turn === 0 ? act({ action: 'write', path: 'docs/ship.md', content: '# Giao hàng\n' }) : act({ action: 'read', path: 'docs/ship.md' });
    const first = (await start(ws, { instruction: 'Viết tài liệu giao hàng', coder: { providerId: providerA }, maxSteps: 2 }).expect(201)).body;
    expect((await wait(first.id)).errorCode).toBe('DEV_TASK_STEP_LIMIT');

    scripts['Viết tiếp tài liệu giao hàng'] = (turn) =>
      [
        act({ action: 'edit', path: 'docs/ship.md', old: '# Giao hàng\n', new: '# Giao hàng\n\nGiao trong 2 ngày.\n' }),
        act({ action: 'finish', summary: 'Đã viết xong tài liệu giao hàng.' }),
      ][turn]!;
    const next = (await start(ws, { instruction: 'Viết tiếp tài liệu giao hàng', coder: { providerId: providerB }, continueFrom: first.id }).expect(201)).body;
    const done = await wait(next.id);
    expect(done).toMatchObject({ status: 'completed', continueFrom: first.id, coder: { name: 'B' } });
    const brief = requestsFor('Viết tiếp tài liệu giao hàng', 'coder')[0]!.body.messages[1].content as string;
    expect(brief).toContain('<previous_steps>');
    expect(brief).toContain('AI lập trình: write docs/ship.md');
    expect(brief).toContain('<workspace_history>');
    expect(brief).toContain('[failed, A A-model] Viết tài liệu giao hàng');
    expect(brief).toContain('docs/ship.md');
    const other = await workspace('Khác');
    await start(other, { instruction: 'x', coder: { providerId: providerB }, continueFrom: first.id }).expect(400);
  });

  it('fails over to another AI when asked, and records which AI did each step', async () => {
    const ws = await workspace('Dự phòng');
    scripts['Có dự phòng'] = () => act({ action: 'finish', summary: 'xong' });
    fake.modes.a = '500';
    const t = (await start(ws, { instruction: 'Có dự phòng', coder: { providerId: providerA }, failover: true }).expect(201)).body;
    const done = await wait(t.id);
    expect(done.status).toBe('completed');
    expect(done.steps[0]).toMatchObject({ providerId: providerB, model: 'B-model', action: 'finish' });

    scripts['Không dự phòng'] = () => act({ action: 'finish', summary: 'xong' });
    const t2 = (await start(ws, { instruction: 'Không dự phòng', coder: { providerId: providerA } }).expect(201)).body;
    const d2 = await wait(t2.id);
    expect(d2.status).toBe('failed');
    expect(d2.steps.map((s: Row) => s.action)).toEqual(['error']);
  });
});
