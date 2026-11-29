import { execFile, spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    readonly code: number | string | null,
  ) {
    super(message);
  }
}

export interface GitRun {
  cwd: string;
  args: string[];
  /** A token for the remote, sent as an HTTP header only for this command. */
  token?: string;
  timeoutMs?: number;
  /** Extra config for this command, e.g. the commit author. */
  config?: Record<string, string>;
  /** Extra environment, e.g. GIT_INDEX_FILE for a snapshot that leaves the real index alone. */
  env?: Record<string, string>;
}

/**
 * Runs the Git command-line tool for the AI Development Studio. Git never runs through a shell
 * and never reads the machine's own Git settings, credential helpers or a repository's hooks:
 * - the user and system config are replaced by an empty file (GIT_CONFIG_GLOBAL, NOSYSTEM);
 * - hooks point at an empty folder, so nothing in a cloned repository runs on this machine;
 * - symbolic links are checked out as plain files, so a file path can never lead outside;
 * - only https (and http when private networks are allowed) remotes, no redirects;
 * - a token travels as an Authorization header in this process's environment, never on the
 *   command line, in a URL or in .git/config.
 */
export class Git {
  private readonly emptyConfig: string;
  private readonly noHooks: string;

  constructor(
    readonly root: string,
    private readonly bin: string,
    private readonly allowHttp: boolean,
  ) {
    const meta = join(root, '.maris');
    mkdirSync(join(meta, 'no-hooks'), { recursive: true });
    this.emptyConfig = join(meta, 'empty.gitconfig');
    if (!existsSync(this.emptyConfig)) writeFileSync(this.emptyConfig, '');
    this.noHooks = join(meta, 'no-hooks');
  }

  /** The config every command runs with (exported for tests through `configOf`). */
  configOf(run: Pick<GitRun, 'token' | 'config'>): [string, string][] {
    const c: [string, string][] = [
      ['core.hooksPath', this.noHooks],
      ['core.symlinks', 'false'],
      ['core.fsmonitor', 'false'],
      ['core.autocrlf', 'false'],
      ['core.quotePath', 'false'],
      // Windows: deep paths of a workspace can pass 260 characters.
      ['core.longpaths', 'true'],
      ['credential.helper', ''],
      ['protocol.allow', 'never'],
      ['protocol.https.allow', 'always'],
      ['protocol.http.allow', this.allowHttp ? 'always' : 'never'],
      ['http.followRedirects', 'false'],
      ['submodule.recurse', 'false'],
      ['commit.gpgSign', 'false'],
      ['tag.gpgSign', 'false'],
      ['gc.auto', '0'],
      ['maintenance.auto', 'false'],
    ];
    if (run.token) c.push(['http.extraHeader', `Authorization: Basic ${Buffer.from(`x-access-token:${run.token}`).toString('base64')}`]);
    for (const [k, v] of Object.entries(run.config ?? {})) c.push([k, v]);
    return c;
  }

  private envOf(run: GitRun): NodeJS.ProcessEnv {
    const config = this.configOf(run);
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      HOME: join(this.root, '.maris'),
      LC_ALL: 'C',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '',
      SSH_ASKPASS: '',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: this.emptyConfig,
      GIT_CONFIG_COUNT: String(config.length),
      GIT_OPTIONAL_LOCKS: '0',
    };
    config.forEach(([k, v], i) => {
      env[`GIT_CONFIG_KEY_${i}`] = k;
      env[`GIT_CONFIG_VALUE_${i}`] = v;
    });
    return { ...env, ...(run.env ?? {}) };
  }

  /** Runs a command whose output is large or binary (e.g. git archive), as a stream. */
  stream(run: GitRun): ChildProcessByStdio<null, Readable, Readable> {
    return spawn(this.bin, run.args, { cwd: run.cwd, env: this.envOf(run), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  }

  run(run: GitRun): Promise<string> {
    const env = this.envOf(run);
    return new Promise((resolve, reject) => {
      execFile(
        this.bin,
        run.args,
        { cwd: run.cwd, env, timeout: run.timeoutMs ?? 60_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
        (err, stdout, stderr) => {
          if (err) {
            const clean = scrub(stderr || err.message, run.token);
            const killed = (err as { killed?: boolean }).killed;
            reject(new GitError(killed ? 'Git chạy quá thời gian cho phép' : firstLine(clean), clean, (err as { code?: number | string }).code ?? null));
            return;
          }
          resolve(stdout);
        },
      );
    });
  }
}

function firstLine(s: string): string {
  const line = s
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /^(fatal|error):/i.test(l));
  return (line ?? s.trim().split('\n')[0] ?? 'Git báo lỗi').slice(0, 500);
}

/** Removes a token (and its Basic form) from text before it is stored or shown. */
export function scrub(text: string, token?: string): string {
  let out = text.replace(/(https?:\/\/)[^/\s@]+@/g, '$1');
  if (token) {
    out = out.split(token).join('***');
    out = out.split(Buffer.from(`x-access-token:${token}`).toString('base64')).join('***');
  }
  return out;
}
