import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import {
  DEV_DEMO_BROWSER_IMAGE,
  DEV_TEST_LIMITS,
  DEV_TEST_SERVICE_INFO,
  type DevDemo,
  JOB_RESULT_MAX_BYTES,
  type DevTestPhase,
  type DevTestProfile,
  type DevTestService,
  type DevTestStepResult,
} from '@maris/contracts';

/**
 * Test runs of the AI Development Studio (job kind dev.test, spec Part 28, 29). The worker fetches
 * a snapshot of the workspace (a .tar.gz) and runs the repository's set-up and test commands in
 * throw-away Docker containers. The code of the repository never runs on this machine itself:
 *  - the files live in a Docker volume, never in a folder of this machine;
 *  - every command runs as an unprivileged user, with no Linux capabilities, a read-only root
 *    file system, and limits on memory, CPU and processes;
 *  - the test steps have no Internet: no network at all, or an internal network that reaches only
 *    the services the profile asks for (postgres, redis). Only the set-up may reach the Internet
 *    (to install dependencies), and only when the profile says so;
 *  - the containers, network and volumes are removed when the run ends.
 *
 * Build DEMO (spec Part 30, steps 14 and 15): when the profile asks for it and every step passed,
 * the built application is started in the same kind of container (no Internet), and a headless
 * browser in another one, on an internal network that reaches only the application, takes a
 * screenshot of each page. The screenshots go to MARIS for the people who approve the change.
 */

export interface DevTestInput {
  runId: string;
  profile: DevTestProfile;
}

export interface DevTestContext {
  signal: AbortSignal;
  report(progress?: number, note?: string, logLine?: string): void;
  /** Saves the snapshot of the workspace to a file. */
  downloadWorkspace(dest: string, maxBytes: number): Promise<number>;
  /** Sends the screenshot of one DEMO page. */
  uploadPreview(index: number, data: Buffer): Promise<void>;
}

/** What a DEMO build found for one page (the screenshot goes separately). */
export interface DemoPageResult {
  index: number;
  page: string;
  status: number | null;
  ok: boolean;
  error: string | null;
}

/** Names of the Docker objects of one run. */
export interface RunNames {
  id: string;
  /** The repository's files (/work). */
  work: string;
  /** HOME, for package caches (/home/runner). */
  home: string;
  network: string;
  service(s: DevTestService): string;
  step(i: number): string;
  /** Build DEMO: the running application, the browser, and where the screenshots go. */
  demoApp: string;
  demoShot: string;
  shots: string;
}

export function runNames(id = randomBytes(6).toString('hex')): RunNames {
  const base = `maris-test-${id}`;
  return {
    id,
    work: `${base}-work`,
    home: `${base}-home`,
    network: `${base}-net`,
    service: (s) => `${base}-${s}`,
    step: (i) => `${base}-step${i}`,
    demoApp: `${base}-demo`,
    demoShot: `${base}-shot`,
    shots: `${base}-shots`,
  };
}

const HOME = '/home/runner';
const USER = '65534:65534';

/** Fills the volumes: unpacks the snapshot from stdin, then gives the files to the run's user. */
export function unpackArgs(n: RunNames, image: string): string[] {
  return [
    'run',
    '--rm',
    '-i',
    '--name',
    `${n.step(0)}-unpack`,
    '--network',
    'none',
    '--cap-drop',
    'ALL',
    // Only what unpacking and handing the files over needs.
    '--cap-add',
    'CHOWN',
    '--cap-add',
    'DAC_OVERRIDE',
    '--cap-add',
    'FOWNER',
    '--security-opt',
    'no-new-privileges',
    '--memory',
    '1024m',
    '--pids-limit',
    '64',
    '--user',
    '0:0',
    '-v',
    `${n.work}:/work`,
    '-v',
    `${n.home}:${HOME}`,
    '--log-driver',
    'none',
    '--entrypoint',
    'sh',
    image,
    '-c',
    `tar -xzf - -C /work && chown -R ${USER} /work ${HOME}`,
  ];
}

/** One service on the run's internal network, reachable by its name (postgres, redis). */
export function serviceArgs(n: RunNames, s: DevTestService): string[] {
  const info = DEV_TEST_SERVICE_INFO[s];
  return [
    'run',
    '-d',
    '--rm',
    '--name',
    n.service(s),
    '--network',
    n.network,
    '--network-alias',
    s,
    '--memory',
    '1024m',
    '--pids-limit',
    '512',
    '--security-opt',
    'no-new-privileges',
    // The database lives in memory: fast, and gone with the container.
    ...(s === 'postgres' ? ['--tmpfs', '/var/lib/postgresql/data:rw,size=1024m'] : []),
    ...Object.entries(info.env).flatMap(([k, v]) => ['--env', `${k}=${v}`]),
    info.image,
  ];
}

/** Tells whether a service is ready (run with `docker exec`). */
export function serviceReadyArgs(n: RunNames, s: DevTestService): string[] {
  return s === 'postgres'
    ? ['exec', n.service(s), 'pg_isready', '-h', '127.0.0.1', '-U', 'test', '-d', 'test']
    : ['exec', n.service(s), 'redis-cli', 'ping'];
}

/**
 * One command of the run. network: "internet" (set-up only), the run's internal network (when it
 * has services), or "none".
 */
export function stepArgs(
  n: RunNames,
  p: DevTestProfile,
  i: number,
  command: string,
  network: 'internet' | 'internal' | 'none',
): string[] {
  const env: Record<string, string> = {
    HOME,
    CI: 'true',
    COREPACK_HOME: `${HOME}/.corepack`,
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    npm_config_update_notifier: 'false',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    // The profile's own values win over the defaults above, except where the files are.
    ...p.env,
  };
  env.HOME = HOME;
  return [
    'run',
    '--rm',
    '--name',
    n.step(i),
    '--network',
    network === 'internet' ? 'bridge' : network === 'internal' ? n.network : 'none',
    '--read-only',
    '--tmpfs',
    `/tmp:rw,exec,nosuid,nodev,size=${DEV_TEST_LIMITS.tmpMb}m`,
    '-v',
    `${n.work}:/work`,
    '-v',
    `${n.home}:${HOME}`,
    '--workdir',
    '/work',
    '--memory',
    `${DEV_TEST_LIMITS.memoryMb}m`,
    '--memory-swap',
    `${DEV_TEST_LIMITS.memoryMb}m`,
    '--cpus',
    String(DEV_TEST_LIMITS.cpus),
    '--pids-limit',
    String(DEV_TEST_LIMITS.pids),
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    USER,
    ...Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]),
    '--entrypoint',
    'sh',
    p.image,
    '-c',
    command,
  ];
}

/** Host name of the DEMO application on the run's internal network. */
export const DEMO_HOST = 'app';

/**
 * The DEMO application: the same sandbox as a step (read-only, no capabilities, limits), but kept
 * running, on the internal network only, under the name "app". PORT tells it where to listen.
 */
export function demoAppArgs(n: RunNames, p: DevTestProfile, demo: DevDemo): string[] {
  const step = stepArgs(n, p, 0, demo.command, 'internal');
  // stepArgs: ['run', '--rm', '--name', <name>, '--network', <net>, ...]; kept (not --rm) for its log.
  const rest = step.slice(6);
  return [
    'run',
    '-d',
    '--name',
    n.demoApp,
    '--network',
    n.network,
    '--network-alias',
    DEMO_HOST,
    '--env',
    `PORT=${demo.port}`,
    '--env',
    'HOST=0.0.0.0',
    '--env',
    'HOSTNAME=0.0.0.0',
    ...rest,
  ];
}

/**
 * The browser: waits for the application, then for each page records its HTTP status and takes a
 * 1280×800 screenshot with headless Chromium. Runs as nobody, read-only, no capabilities, and
 * reaches only the application. Writes <index>.png and result.json to /shots.
 */
export const DEMO_SHOT_SCRIPT = `
const { execFileSync } = require('node:child_process');
const { readdirSync, writeFileSync, statSync } = require('node:fs');
const base = process.env.DEMO_BASE;
const pages = JSON.parse(process.env.DEMO_PAGES);
const wait = Number(process.env.DEMO_READY_SECONDS);
const until = Date.now() + wait * 1000;
const dir = readdirSync('/ms-playwright').find((d) => d.startsWith('chromium_headless_shell-'));
const chrome = '/ms-playwright/' + dir + '/chrome-linux/headless_shell';
const why = (e) => String((e && e.cause && e.cause.code) || (e && e.message) || e);
const save = (r) => writeFileSync('/shots/result.json', JSON.stringify(r));
(async () => {
  let ready = false, last = '';
  while (!ready && Date.now() < until) {
    try { await fetch(base + pages[0], { redirect: 'manual', signal: AbortSignal.timeout(5000) }); ready = true; }
    catch (e) { last = why(e); await new Promise((r) => setTimeout(r, 1000)); }
  }
  if (!ready) {
    console.log('Ứng dụng không trả lời sau ' + wait + ' giây (' + last + ')');
    save({ ready: false, pages: [] });
    process.exit(1);
  }
  console.log('Ứng dụng đã chạy');
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    let status = null, error = null;
    try { status = (await fetch(base + p, { signal: AbortSignal.timeout(30000) })).status; } catch (e) { error = why(e); }
    try {
      execFileSync(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
        '--window-size=1280,800', '--virtual-time-budget=10000', '--screenshot=/shots/' + i + '.png', base + p], { timeout: 90000, stdio: 'pipe' });
      statSync('/shots/' + i + '.png');
    } catch (e) { error = error || 'Không chụp được trang'; }
    const ok = !error && status !== null && status < 400;
    console.log(p + ': ' + (status === null ? '-' : status) + (error ? ' (' + error + ')' : ''));
    out.push({ index: i, page: p, status, ok, error });
  }
  save({ ready: true, pages: out });
  process.exit(out.every((x) => x.ok) ? 0 : 1);
})();
`;

export function demoShotArgs(n: RunNames, demo: DevDemo): string[] {
  return [
    'run',
    '--name',
    n.demoShot,
    '--network',
    n.network,
    '--read-only',
    '--tmpfs',
    '/tmp:rw,exec,nosuid,nodev,size=512m',
    '-v',
    `${n.shots}:/shots`,
    '--memory',
    '2048m',
    '--cpus',
    '1',
    '--pids-limit',
    '512',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    USER,
    '--env',
    'HOME=/tmp',
    '--env',
    `DEMO_BASE=http://${DEMO_HOST}:${demo.port}`,
    '--env',
    `DEMO_PAGES=${JSON.stringify(demo.pages)}`,
    '--env',
    `DEMO_READY_SECONDS=${demo.readySeconds}`,
    '--log-driver',
    'none',
    '--entrypoint',
    'node',
    DEV_DEMO_BROWSER_IMAGE,
    '-e',
    DEMO_SHOT_SCRIPT,
  ];
}

/** Reads what the browser wrote, keeping only well-formed pages of the profile. */
export function readDemoResult(raw: string, demo: DevDemo): DemoPageResult[] {
  let parsed: { pages?: unknown } = {};
  try {
    parsed = JSON.parse(raw) as { pages?: unknown };
  } catch {
    /* treated as no pages */
  }
  const got = Array.isArray(parsed.pages) ? (parsed.pages as Record<string, unknown>[]) : [];
  return demo.pages.map((page, index) => {
    const r = got.find((g) => g && g.index === index && g.page === page);
    if (!r) return { index, page, status: null, ok: false, error: 'Không chụp được trang' };
    const status = typeof r.status === 'number' ? r.status : null;
    const error = typeof r.error === 'string' ? r.error.slice(0, 300) : null;
    return { index, page, status, ok: r.ok === true && !error && status !== null && status < 400, error };
  });
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Output as it is kept: no terminal codes or control characters (they bloat the JSON). */
export function cleanOutput(s: string): string {
  return s.replace(ANSI, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(CONTROL, '');
}

/** Keeps the last `max` bytes of a stream. */
class Tail {
  private parts: Buffer[] = [];
  private size = 0;
  truncated = false;
  constructor(private readonly max: number) {}
  push(chunk: Buffer): void {
    this.parts.push(chunk);
    this.size += chunk.length;
    while (this.size > this.max && this.parts.length > 1) {
      this.size -= this.parts.shift()!.length;
      this.truncated = true;
    }
    if (this.size > this.max) {
      this.parts[0] = this.parts[0]!.subarray(this.size - this.max);
      this.size = this.max;
      this.truncated = true;
    }
  }
  text(): string {
    return Buffer.concat(this.parts).toString('utf8');
  }
}

/** The end of `s`, at most `max` bytes. */
function tailOf(s: string, max: number): string {
  const b = Buffer.from(s, 'utf8');
  return b.length <= max ? s : b.subarray(b.length - max).toString('utf8').replace(/^\uFFFD+/, '');
}

/**
 * Shares the output budget between the steps: the first failing step keeps the most, the others
 * share what is left. Keeps the result under the server's size limit.
 */
export function fitOutputs(steps: DevTestStepResult[], total: number = DEV_TEST_LIMITS.outputTotalBytes): DevTestStepResult[] {
  let budget = total;
  for (;;) {
    const bad = steps.findIndex((s) => !s.skipped && s.exitCode !== 0);
    const others = steps.filter((s, i) => i !== bad && s.output).length;
    const badMax = bad >= 0 ? Math.min(Buffer.byteLength(steps[bad]!.output), Math.floor(budget * (others ? 0.66 : 1))) : 0;
    const each = others ? Math.floor((budget - badMax) / others) : 0;
    const out = steps.map((s, i) => {
      const max = i === bad ? badMax : each;
      const output = tailOf(s.output, max);
      return { ...s, output, truncated: s.truncated || output.length < s.output.length };
    });
    if (Buffer.byteLength(JSON.stringify({ steps: out })) <= JOB_RESULT_MAX_BYTES - 2048 || budget < 2048) return out;
    budget = Math.floor(budget * 0.8);
  }
}

const docker = (args: string[], timeoutMs: number) =>
  new Promise<{ ok: boolean; out: string }>((resolve) =>
    execFile('docker', args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, out, errOut) =>
      resolve({ ok: !err, out: `${String(out)}${String(errOut)}`.trim() }),
    ),
  );

interface Ran {
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  output: string;
  truncated: boolean;
}

/** Runs one container to its end; it is killed (by name) on time-out or cancel. */
function runContainer(args: string[], name: string, opts: { signal: AbortSignal; timeoutMs: number; stdinFile?: string }): Promise<Ran> {
  const tail = new Tail(DEV_TEST_LIMITS.outputTotalBytes);
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: [opts.stdinFile ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
    let timedOut = false;
    let cancelled = false;
    let killed = false;
    const kill = () => {
      if (killed) return;
      killed = true;
      void docker(['kill', name], 30_000).then(() => child.kill());
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, opts.timeoutMs);
    const onAbort = () => {
      cancelled = true;
      kill();
    };
    if (opts.signal.aborted) onAbort();
    else opts.signal.addEventListener('abort', onAbort, { once: true });
    child.stdout!.on('data', (c: Buffer) => tail.push(c));
    child.stderr!.on('data', (c: Buffer) => tail.push(c));
    if (opts.stdinFile && child.stdin) {
      child.stdin.on('error', () => undefined);
      createReadStream(opts.stdinFile).on('error', () => child.stdin!.end()).pipe(child.stdin);
    }
    const done = (code: number | null, extra = '') => {
      clearTimeout(timer);
      opts.signal.removeEventListener('abort', onAbort);
      resolve({
        exitCode: timedOut || cancelled ? null : code,
        timedOut,
        cancelled,
        durationMs: Date.now() - t0,
        output: cleanOutput(tail.text() + extra),
        truncated: tail.truncated,
      });
    };
    child.on('error', (e) => done(127, `\n${e.message}`));
    child.on('close', (code) => done(code));
  });
}

const entry = (name: string, phase: DevTestPhase, r: Partial<Ran> = {}): DevTestStepResult => ({
  name,
  phase,
  exitCode: r.exitCode === undefined ? null : r.exitCode,
  timedOut: r.timedOut ?? false,
  skipped: false,
  durationMs: r.durationMs ?? 0,
  output: r.output ?? '',
  truncated: r.truncated ?? false,
});

class Cancelled extends Error {}

/** Runs one test run and returns every step's result (also when a step fails). */
export async function runDevTest(
  input: DevTestInput,
  ctx: DevTestContext,
): Promise<{ steps: DevTestStepResult[]; demo?: DemoPageResult[] }> {
  const p = input.profile;
  const n = runNames();
  const dir = await mkdtemp(join(os.tmpdir(), 'maris-test-'));
  const steps: DevTestStepResult[] = [];
  const stepMs = p.stepMinutes * 60_000;
  const created = { network: false, services: [] as DevTestService[], volumes: false, demo: false };
  const check = () => {
    if (ctx.signal.aborted) throw new Cancelled();
  };
  try {
    // ---- preparing: snapshot, image, volumes, services
    const t0 = Date.now();
    const prep: string[] = [];
    const prepFail = (msg: string) => {
      steps.push(entry('Chuẩn bị', 'services', { exitCode: 1, durationMs: Date.now() - t0, output: [...prep, msg].join('\n') }));
      return { steps: fitOutputs(steps) };
    };
    ctx.report(2, 'Tải bản chụp nhánh làm việc');
    const file = join(dir, 'workspace.tar.gz');
    const size = await ctx.downloadWorkspace(file, DEV_TEST_LIMITS.snapshotMaxBytes).catch((e: Error) => {
      check();
      throw new Error(`Không tải được bản chụp nhánh làm việc: ${e.message}`);
    });
    prep.push(`Bản chụp: ${Math.round(size / 1024)} KB`);
    check();
    const images = [p.image, ...p.services.map((s) => DEV_TEST_SERVICE_INFO[s].image)];
    for (const image of images) {
      if ((await docker(['image', 'inspect', image], 30_000)).ok) continue;
      ctx.report(5, `Tải ảnh ${image}`);
      const r = await docker(['pull', image], 15 * 60_000);
      check();
      if (!r.ok) return prepFail(`Không tải được ảnh Docker ${image}:\n${r.out.slice(-2000)}`);
      prep.push(`Đã tải ảnh ${image}`);
    }
    ctx.report(10, 'Giải nén mã nguồn');
    for (const v of [n.work, n.home]) {
      const r = await docker(['volume', 'create', v], 30_000);
      if (!r.ok) return prepFail(`Không tạo được ổ đĩa Docker: ${r.out}`);
    }
    created.volumes = true;
    const unpack = await runContainer(unpackArgs(n, p.image), `${n.step(0)}-unpack`, { signal: ctx.signal, timeoutMs: 10 * 60_000, stdinFile: file });
    check();
    if (unpack.exitCode !== 0) return prepFail(`Không giải nén được mã nguồn:\n${unpack.output}`);
    await rm(file, { force: true });

    if (p.services.length) {
      ctx.report(15, 'Khởi động dịch vụ');
      const r = await docker(['network', 'create', '--internal', n.network], 30_000);
      if (!r.ok) return prepFail(`Không tạo được mạng nội bộ: ${r.out}`);
      created.network = true;
      for (const s of p.services) {
        const started = await docker(serviceArgs(n, s), 60_000);
        if (!started.ok) return prepFail(`Không khởi động được ${DEV_TEST_SERVICE_INFO[s].label}: ${started.out.slice(-2000)}`);
        created.services.push(s);
      }
      for (const s of p.services) {
        const until = Date.now() + 90_000;
        let ready = false;
        while (!ready && Date.now() < until) {
          check();
          ready = (await docker(serviceReadyArgs(n, s), 10_000)).ok;
          if (!ready) await new Promise((ok) => setTimeout(ok, 1000));
        }
        if (!ready) {
          const logs = await docker(['logs', '--tail', '50', n.service(s)], 10_000);
          return prepFail(`${DEV_TEST_SERVICE_INFO[s].label} không sẵn sàng sau 90 giây:\n${logs.out}`);
        }
        prep.push(`${DEV_TEST_SERVICE_INFO[s].label} sẵn sàng`);
      }
    }
    steps.push(entry('Chuẩn bị', 'services', { exitCode: 0, durationMs: Date.now() - t0, output: prep.join('\n') }));

    // ---- set-up, then the steps; stop at the first failure
    const inner: 'internal' | 'none' = p.services.length ? 'internal' : 'none';
    const plan: { name: string; phase: DevTestPhase; command: string; network: 'internet' | 'internal' | 'none' }[] = [
      ...(p.setup ? [{ name: 'Cài đặt', phase: 'setup' as const, command: p.setup, network: p.setupNetwork ? ('internet' as const) : inner }] : []),
      ...p.steps.map((s) => ({ name: s.name, phase: 'step' as const, command: s.command, network: inner })),
    ];
    let failed = false;
    for (const [i, s] of plan.entries()) {
      if (failed) {
        steps.push({ ...entry(s.name, s.phase), skipped: true });
        continue;
      }
      check();
      ctx.report(20 + Math.round((i / plan.length) * 75), `Đang chạy: ${s.name}`, `Bắt đầu ${s.name}`);
      const r = await runContainer(stepArgs(n, p, i + 1, s.command, s.network), n.step(i + 1), { signal: ctx.signal, timeoutMs: stepMs });
      if (r.cancelled) throw new Cancelled();
      const res = entry(s.name, s.phase, r);
      if (r.timedOut) res.output += `\n[MARIS] Dừng vì chạy quá ${p.stepMinutes} phút`;
      steps.push(res);
      if (r.exitCode !== 0) failed = true;
    }
    // ---- Build DEMO: start the application, shoot its pages
    let demo: DemoPageResult[] | undefined;
    if (p.demo) {
      if (failed) steps.push({ ...entry('Build DEMO', 'demo'), skipped: true });
      else {
        check();
        if (!created.network) {
          const r = await docker(['network', 'create', '--internal', n.network], 30_000);
          if (!r.ok) throw new Error(`Không tạo được mạng nội bộ: ${r.out}`);
          created.network = true;
        }
        created.demo = true;
        const res = await runDemo(n, p, p.demo, dir, ctx);
        if (res.cancelled) throw new Cancelled();
        steps.push(res.step);
        demo = res.pages;
        if (res.step.exitCode !== 0) failed = true;
      }
    }
    ctx.report(100, failed ? 'Có bước lỗi' : p.demo ? 'Tất cả các bước đạt, đã có bản DEMO' : 'Tất cả các bước đạt');
    return { steps: fitOutputs(steps), ...(demo ? { demo } : {}) };
  } finally {
    if (created.demo) {
      await docker(['rm', '-f', n.demoShot, n.demoApp], 30_000);
      await docker(['volume', 'rm', '-f', n.shots], 30_000);
    }
    for (const s of created.services) await docker(['rm', '-f', '-v', n.service(s)], 30_000);
    if (created.network) await docker(['network', 'rm', n.network], 30_000);
    if (created.volumes) {
      // A step container killed a moment ago may still hold the volume.
      const names = [`${n.step(0)}-unpack`, ...Array.from({ length: p.steps.length + 1 }, (_, i) => n.step(i + 1))];
      await docker(['rm', '-f', ...names], 30_000);
      await docker(['volume', 'rm', '-f', n.work, n.home], 30_000);
    }
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Starts the application and takes the screenshots. The step fails when the application does not
 * answer, or a page answers with an error or cannot be shot; its output is the browser's report
 * and, when something failed, the end of the application's own log.
 */
async function runDemo(
  n: RunNames,
  p: DevTestProfile,
  demo: DevDemo,
  dir: string,
  ctx: DevTestContext,
): Promise<{ step: DevTestStepResult; pages: DemoPageResult[]; cancelled: boolean }> {
  const t0 = Date.now();
  const log: string[] = [];
  const finish = (exitCode: number | null, pages: DemoPageResult[], extra: Partial<DevTestStepResult> = {}) => ({
    step: { ...entry('Build DEMO', 'demo'), exitCode, durationMs: Date.now() - t0, output: cleanOutput(log.join('\n')), ...extra },
    pages,
    cancelled: false,
  });
  const none = demo.pages.map((page, index) => ({ index, page, status: null, ok: false, error: 'Không chạy được bản DEMO' }));

  if (!(await docker(['image', 'inspect', DEV_DEMO_BROWSER_IMAGE], 30_000)).ok) {
    ctx.report(96, 'Tải trình duyệt cho bản DEMO (lần đầu, khoảng 2 GB)');
    const r = await docker(['pull', DEV_DEMO_BROWSER_IMAGE], 30 * 60_000);
    if (ctx.signal.aborted) return { ...finish(null, none), cancelled: true };
    if (!r.ok) {
      log.push(`Không tải được ảnh Docker ${DEV_DEMO_BROWSER_IMAGE}:`, r.out.slice(-2000));
      return finish(1, none);
    }
  }
  // Where the browser writes: a volume handed to the browser's user.
  const vol = await docker(['volume', 'create', n.shots], 30_000);
  const own = vol.ok
    ? await docker(
        ['run', '--rm', '--network', 'none', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--user', '0:0', '-v', `${n.shots}:/shots`, '--entrypoint', 'chown', p.image, USER, '/shots'],
        60_000,
      )
    : vol;
  if (!own.ok) {
    log.push(`Không chuẩn bị được chỗ lưu ảnh: ${own.out}`);
    return finish(1, none);
  }

  ctx.report(96, 'Khởi động bản DEMO');
  const app = await docker(demoAppArgs(n, p, demo), 60_000);
  if (!app.ok) {
    log.push(`Không khởi động được ứng dụng: ${app.out.slice(-2000)}`);
    return finish(1, none);
  }
  log.push(`$ ${demo.command}`, `Cổng ${demo.port}; chờ tối đa ${demo.readySeconds} giây`);
  ctx.report(97, 'Chụp các trang của bản DEMO', 'Build DEMO');
  const shot = await runContainer(demoShotArgs(n, demo), n.demoShot, {
    signal: ctx.signal,
    timeoutMs: (demo.readySeconds + demo.pages.length * 120 + 60) * 1000,
  });
  if (shot.cancelled) return { ...finish(null, none), cancelled: true };
  log.push(shot.output.trim());
  if (shot.timedOut) log.push('[MARIS] Trình duyệt chạy quá thời gian cho phép');

  // Copy the screenshots out of the volume, then send them.
  const out = join(dir, 'shots');
  const cp = await docker(['cp', `${n.demoShot}:/shots/.`, out], 120_000);
  const pages = cp.ok ? readDemoResult(await readFile(join(out, 'result.json'), 'utf8').catch(() => ''), demo) : none;
  for (const pg of pages) {
    const png = await readFile(join(out, `${pg.index}.png`)).catch(() => null);
    if (!png) continue;
    if (png.length > DEV_TEST_LIMITS.demoImageMaxBytes) {
      pg.ok = false;
      pg.error = 'Ảnh chụp quá lớn';
      continue;
    }
    try {
      await ctx.uploadPreview(pg.index, png);
    } catch (e) {
      if (ctx.signal.aborted) return { ...finish(null, pages), cancelled: true };
      pg.ok = false;
      pg.error = `Không gửi được ảnh: ${(e as Error).message}`.slice(0, 300);
    }
  }
  const ok = !shot.timedOut && shot.exitCode === 0 && pages.every((x) => x.ok);
  if (!ok) {
    const appLog = await docker(['logs', '--tail', '60', n.demoApp], 30_000);
    if (appLog.out) log.push('--- Nhật ký ứng dụng ---', appLog.out.slice(-6000));
  }
  return finish(ok ? 0 : 1, pages, { timedOut: shot.timedOut });
}

export { Cancelled as DevTestCancelled };
