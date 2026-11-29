import type { DevUpgradeCheck } from '@maris/contracts';
import { canonical, classifyPath, compareVersions, nextVersion, releaseBlockers, releaseNotes, scanSecrets, touchesApproval } from './release-rules';

const diff = (path: string, lines: string[]) => [`diff --git a/${path} b/${path}`, 'new file mode 100644', '--- /dev/null', `+++ b/${path}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join('\n');
const check = (key: string, status: DevUpgradeCheck['status']): DevUpgradeCheck => ({ key, status, label: key, detail: '' });

describe('release rules (spec Part 30)', () => {
  it('classifies changed files into the three approval levels', () => {
    const level = (p: string) => classifyPath(p).level;
    // Level 1: text, prompts, workflows, configuration values.
    expect(level('README.md')).toBe(1);
    expect(level('docs/guide/setup.txt')).toBe(1);
    expect(level('prompts/sales.txt')).toBe(1);
    expect(level('workflows/daily.yaml')).toBe(1);
    expect(level('config/shop.json')).toBe(1);
    // Level 2: application code, plugins, skills.
    expect(level('apps/web/components/Button.tsx')).toBe(2);
    expect(level('plugins/zalo/index.ts')).toBe(2);
    expect(level('src/app.ts')).toBe(2);
    // Level 3: database, security, infrastructure, dependencies, back end, the approval itself.
    expect(level('packages/db/migrations/0040_x.sql')).toBe(3);
    expect(level('apps/api/src/auth/auth.guard.ts')).toBe(3);
    expect(level('apps/api/src/finance/finance.service.ts')).toBe(3);
    expect(level('.github/workflows/ci.yml')).toBe(3);
    expect(level('Dockerfile')).toBe(3);
    expect(level('package.json')).toBe(3);
    expect(level('pnpm-lock.yaml')).toBe(3);
    expect(level('.env.production')).toBe(3);
    expect(level('apps/web/lib/permissions.ts')).toBe(3);
    expect(level('src/release-rules.ts')).toBe(3);
    // A docs file under the database folder is still the database.
    expect(level('packages/db/README.md')).toBe(3);
    // Windows paths and case do not matter.
    expect(level('PACKAGES\\DB\\schema.ts')).toBe(3);
    expect(level('.env.example')).toBe(2);
  });

  it('knows a change to the approval mechanism', () => {
    expect(touchesApproval('apps/api/src/dev/releases.service.ts')).toBe(true);
    expect(touchesApproval('apps/api/src/tenancy/tenant.guard.ts')).toBe(true);
    expect(touchesApproval('packages/contracts/src/permissions.ts')).toBe(true);
    expect(touchesApproval('apps/web/app/dev/approvals/page.tsx')).toBe(true);
    expect(touchesApproval('src/app.ts')).toBe(false);
  });

  it('finds secrets in what a change adds, not in placeholders', () => {
    const found = scanSecrets(
      [
        diff('src/pay.ts', ['const a = 1;', `export const key = "${'sk_live_' + 'a1B2c3D4e5F6g7H8i9J0k1L2'}";`]),
        diff('certs/server.pem', ['x']),
        diff('.env', ['A=1']),
        diff('src/ok.ts', ['const password = process.env.DB_PASSWORD;', 'const token = "<your-token-here>";', 'const apiKey = "xxxxxxxxxxxxxxxx";']),
        diff('.env.example', ['DB_PASSWORD=changeme']),
        diff('src/gh.ts', [`const t = "${'ghp_' + 'A'.repeat(36)}";`]),
      ].join('\n'),
    );
    expect(found).toEqual([
      { path: 'src/pay.ts', line: 2, kind: 'Stripe key' },
      { path: 'certs/server.pem', line: null, kind: 'File bí mật không được đưa vào Git' },
      { path: '.env', line: null, kind: 'File bí mật không được đưa vào Git' },
      { path: 'src/gh.ts', line: 1, kind: 'GitHub token' },
    ]);
    // Removed lines and context lines are not looked at.
    expect(scanSecrets(['--- a/x.ts', '+++ b/x.ts', '@@ -1,2 +1,1 @@', `-const k = "${'AKIA' + 'ABCDEFGHIJKLMNOP'}";`, ' ok'].join('\n'))).toEqual([]);
  });

  it('counts versions: level 3 raises the minor number, the others the patch', () => {
    expect(nextVersion(null, 1)).toBe('v0.0.1');
    expect(nextVersion(null, 3)).toBe('v0.1.0');
    expect(nextVersion('v1.4.2', 2)).toBe('v1.4.3');
    expect(nextVersion('v1.4.2', 3)).toBe('v1.5.0');
    expect(['v0.10.0', 'v0.2.1', 'v0.2.0'].sort(compareVersions)).toEqual(['v0.2.0', 'v0.2.1', 'v0.10.0']);
  });

  it('blocks a release until the rules of its level hold', () => {
    const ok = [check('security', 'ok'), check('tests', 'ok')];
    expect(releaseBlockers({ status: 'review', level: 1, checks: [check('security', 'ok'), check('tests', 'warn')] })).toEqual([]);
    expect(releaseBlockers({ status: 'review', level: 2, checks: [check('security', 'fail'), check('tests', 'ok')] })).toEqual(['Kiểm tra bảo mật phát hiện bí mật trong thay đổi']);
    expect(releaseBlockers({ status: 'review', level: 2, checks: [check('security', 'ok'), check('tests', 'fail')] })).toEqual(['Kiểm thử trên đúng bản này bị lỗi']);
    expect(releaseBlockers({ status: 'review', level: 3, checks: ok })).toEqual(['Cấp 3 phải được duyệt trước khi phát hành']);
    expect(releaseBlockers({ status: 'approved', level: 3, checks: [check('security', 'ok')] })).toEqual(['Cấp 3 cần kiểm thử đạt trên đúng bản này']);
    expect(releaseBlockers({ status: 'approved', level: 3, checks: ok })).toEqual([]);
    expect(releaseBlockers({ status: 'released', level: 1, checks: ok })).toEqual(['Bản nâng cấp này không còn chờ phát hành']);
  });

  it('signs the same bytes whatever the key order', () => {
    expect(canonical({ b: 1, a: [{ d: null, c: 'x' }], u: undefined })).toBe('{"a":[{"c":"x","d":null}],"b":1}');
    const notes = releaseNotes({
      version: 'v0.0.1',
      title: 'Sửa',
      description: '',
      level: 1,
      files: [{ path: 'README.md', state: 'modified' }],
      checks: [check('security', 'ok')],
      approvedBy: null,
      releasedBy: 'Chủ shop',
    });
    expect(notes.split('\n')).toEqual(expect.arrayContaining(['v0.0.1: Sửa', 'Cấp 1. Phát hành bởi Chủ shop.', '- README.md (modified)', '✓ security: ']));
  });
});
