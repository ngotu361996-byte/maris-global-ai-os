import { cleanPath, DevPathError, looksBinary, parseDiff, parseGrep, parseLog, parseStatus, safeRemote, workspaceBranch, LOG_FORMAT } from './rules';
import { Git, scrub } from './git';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('dev studio rules (Sprint 35)', () => {
  it('keeps paths inside the workspace and out of .git', () => {
    expect(cleanPath('')).toBe('');
    expect(cleanPath('./src//app.ts')).toBe('src/app.ts');
    expect(cleanPath('src\\lib\\a.ts')).toBe('src/lib/a.ts');
    expect(cleanPath('/README.md')).toBe('README.md');
    for (const bad of ['..', '../x', 'a/../../x', '.git', 'a/.GIT/config', 'C:/Windows', 'a\0b', 'a\nb'])
      expect(() => cleanPath(bad)).toThrow(DevPathError);
    expect(cleanPath('.github/workflows/ci.yml')).toBe('.github/workflows/ci.yml');
  });

  it('names workspace branches after the title', () => {
    const id = '01933b6e-0000-7000-8000-00000000abcd';
    expect(workspaceBranch('Đổi giá cần câu!', id)).toBe('maris/doi-gia-can-cau-0000abcd');
    expect(workspaceBranch('???', id)).toBe('maris/0000abcd');
    expect(workspaceBranch('a'.repeat(100), id)).toMatch(/^maris\/a{40}-0000abcd$/);
  });

  it('hides tokens in addresses and Git messages', () => {
    expect(safeRemote('https://user:tok@github.com/a/b.git')).toBe('https://github.com/a/b.git');
    const t = 'ghp_abcdefghijklmnop';
    const basic = Buffer.from(`x-access-token:${t}`).toString('base64');
    expect(scrub(`fatal: could not read https://x:${t}@github.com ${basic}`, t)).toBe('fatal: could not read https://github.com ***');
  });

  it('runs Git without hooks, credential helpers, symbolic links or other protocols', () => {
    const g = new Git(mkdtempSync(join(tmpdir(), 'maris-git-cfg-')), 'git', false);
    const c = Object.fromEntries(g.configOf({ token: 'tok' }));
    expect(c['core.hooksPath']).toMatch(/no-hooks$/);
    expect(c).toMatchObject({ 'core.symlinks': 'false', 'credential.helper': '', 'protocol.allow': 'never', 'protocol.http.allow': 'never', 'http.followRedirects': 'false' });
    expect(c['http.extraHeader']).toBe(`Authorization: Basic ${Buffer.from('x-access-token:tok').toString('base64')}`);
    expect(Object.fromEntries(new Git(mkdtempSync(join(tmpdir(), 'maris-git-cfg-')), 'git', true).configOf({}))['protocol.http.allow']).toBe('always');
  });

  it('reads git status, log, grep and diff output', () => {
    expect(parseStatus(' M src/a.ts\0?? new.md\0R  b.ts\0a.ts\0 D old.ts\0 A ita.ts\0')).toEqual([
      { path: 'src/a.ts', state: 'modified' },
      { path: 'new.md', state: 'added' },
      { path: 'b.ts', state: 'renamed' },
      { path: 'old.ts', state: 'deleted' },
      { path: 'ita.ts', state: 'added' },
    ]);
    expect(LOG_FORMAT).toContain('%H');
    expect(parseLog('abc\x1fTú\x1f2026-11-29T12:00:00+07:00\x1fĐổi giá\n')).toEqual([{ sha: 'abc', author: 'Tú', at: '2026-11-29T12:00:00+07:00', message: 'Đổi giá' }]);
    expect(parseGrep('src/a.ts\x002\x00const x = 1\nb.ts\x0010\x00y\n', 1)).toEqual({ hits: [{ path: 'src/a.ts', line: 2, text: 'const x = 1' }], truncated: true });
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1..2 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,2 @@',
      '-a',
      '+b',
      '+c',
      ' d',
      'diff --git a/new.md b/new.md',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/new.md',
      '@@ -0,0 +1 @@',
      '+x',
      'diff --git a/old.ts b/old.ts',
      'deleted file mode 100644',
      '--- a/old.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-gone',
      'diff --git a/x.png b/x.png',
      'index 1..2 100644',
      'Binary files a/x.png and b/x.png differ',
      'diff --git a/a.ts b/b.ts',
      'similarity index 100%',
      'rename from a.ts',
      'rename to b.ts',
      '',
    ].join('\n');
    expect(parseDiff(diff).map((f) => [f.path, f.oldPath, f.state, f.additions, f.deletions, f.binary])).toEqual([
      ['src/a.ts', null, 'modified', 2, 1, false],
      ['new.md', null, 'added', 1, 0, false],
      ['old.ts', null, 'deleted', 0, 1, false],
      ['x.png', null, 'modified', 0, 0, true],
      ['b.ts', 'a.ts', 'renamed', 0, 0, false],
    ]);
    expect(looksBinary(Buffer.from([1, 2, 0, 3]))).toBe(true);
    expect(looksBinary(Buffer.from('xin chào'))).toBe(false);
  });
});
