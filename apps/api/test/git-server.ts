import { execFileSync, spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * A Git server for tests: Git's own smart HTTP (`git http-backend`) behind a small HTTP server
 * that wants `Authorization: Basic x-access-token:<token>`, so clone, fetch and push go over the
 * network like a real host.
 */
export interface GitServer {
  url: string;
  root: string;
  requests: { auth: string | undefined }[];
  git(args: string[], repo?: string): string;
  close(): Promise<void>;
}

const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' };

export async function startGitServer(token: string): Promise<GitServer> {
  const root = mkdtempSync(join(tmpdir(), 'maris-git-'));
  const git = (args: string[], cwd = root) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });

  // shop.git: main (README, src/app.ts, a symbolic link) and feature; empty.git: no commits.
  const work = join(root, 'work');
  mkdirSync(join(work, 'src'), { recursive: true });
  git(['init', '-q', '-b', 'main', work]);
  writeFileSync(join(work, 'README.md'), '# Shop\n\nCửa hàng đồ câu.\n');
  writeFileSync(join(work, 'src', 'app.ts'), 'export const price = 100;\nexport const name = "Cần câu";\n');
  symlinkSync('/etc/passwd', join(work, 'passwd-link'));
  git(['add', '-A'], work);
  git(['commit', '-q', '-m', 'First'], work);
  git(['checkout', '-q', '-b', 'feature'], work);
  writeFileSync(join(work, 'FEATURE.md'), 'feature\n');
  git(['add', '-A'], work);
  git(['commit', '-q', '-m', 'Feature'], work);
  git(['checkout', '-q', 'main'], work);
  git(['clone', '-q', '--bare', work, join(root, 'shop.git')]);
  git(['config', 'http.receivepack', 'true'], join(root, 'shop.git'));
  git(['init', '-q', '--bare', join(root, 'empty.git')]);

  const requests: { auth: string | undefined }[] = [];
  const expected = `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
  const server: Server = createServer((req, res) => {
    requests.push({ auth: req.headers.authorization });
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end();
      return;
    }
    const u = new URL(req.url!, 'http://x');
    const cgi = spawn('git', ['http-backend'], {
      env: {
        ...env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        REMOTE_USER: 'test',
        REQUEST_METHOD: req.method,
        PATH_INFO: decodeURIComponent(u.pathname),
        QUERY_STRING: u.search.slice(1),
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '',
      },
    });
    req.pipe(cgi.stdin);
    const chunks: Buffer[] = [];
    cgi.stdout.on('data', (c: Buffer) => chunks.push(c));
    cgi.on('close', () => {
      const out = Buffer.concat(chunks);
      const split = out.indexOf('\r\n\r\n');
      const head = out.subarray(0, split).toString();
      const body = out.subarray(split + 4);
      let status = 200;
      const headers: Record<string, string> = {};
      for (const line of head.split('\r\n')) {
        const i = line.indexOf(':');
        const k = line.slice(0, i).trim();
        const v = line.slice(i + 1).trim();
        if (k.toLowerCase() === 'status') status = Number(v.split(' ')[0]);
        else if (k) headers[k] = v;
      }
      res.writeHead(status, headers).end(body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    root,
    requests,
    git: (args, repo = 'shop.git') => git(args, join(root, repo)),
    close: () => new Promise((r) => server.close(() => r())),
  };
}
