import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import {
  DEV_TEST_LIMITS,
  DEV_TEST_SERVICE_INFO,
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
export async function runDevTest(input: DevTestInput, ctx: DevTestContext): Promise<{ steps: DevTestStepResult[] }> {
  const p = input.profile;
  const n = runNames();
  const dir = await mkdtemp(join(os.tmpdir(), 'maris-test-'));
  const steps: DevTestStepResult[] = [];
  const stepMs = p.stepMinutes * 60_000;
  const created = { network: false, services: [] as DevTestService[], volumes: false };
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
    ctx.report(100, failed ? 'Có bước lỗi' : 'Tất cả các bước đạt');
    return { steps: fitOutputs(steps) };
  } finally {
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

export { Cancelled as DevTestCancelled };
