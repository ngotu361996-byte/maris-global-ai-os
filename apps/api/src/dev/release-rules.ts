import { DEV_VERSION_RE, type DevUpgradeCheck, type DevUpgradeLevel } from '@maris/contracts';

/**
 * Rules of the self-upgrade pipeline (spec Part 30): how a change is classified, what the
 * security scan looks for, which version comes next, and when a release is refused. Kept apart
 * from the services so they can be tested on their own and so no AI action reaches them: the
 * coding engine has no tool that changes a level, a check or an approval.
 */

interface Rule {
  level: DevUpgradeLevel;
  test: RegExp;
  reason: string;
}

/** Checked in order; the first that matches decides. Paths are lower case, with /. */
const RULES: Rule[] = [
  // The approval and release mechanism itself, and who may do what: always level 3. A word
  // counts at the start of any part of a name (tenant.guard.ts, role-permissions/).
  { level: 3, test: /(^|[/._-])(release|approv|upgrade|permission|guard|rbac|polic)[^/]*(\/|$)/, reason: 'Cơ chế phê duyệt, phát hành hoặc phân quyền' },
  { level: 3, test: /(^|\/)\.env($|\.(?!example$|sample$|template$))/, reason: 'File môi trường' },
  { level: 3, test: /(^|\/)(migrations?|db|database|schema|prisma|drizzle)(\/|$)|\.sql$|(^|\/)schema\.[a-z]+$/, reason: 'Database' },
  { level: 3, test: /(^|\/)(auth|security|secrets?|vault|crypto|tenancy|tenants?|identity|rls)(\/|$|\.)/, reason: 'Bảo mật, xác thực, phân quyền' },
  { level: 3, test: /(^|\/)\.github\/|(^|\/)(dockerfile|docker-compose[^/]*|compose\.ya?ml)$|(^|\/)(infra|deploy|deployment|k8s|helm|terraform)(\/|$)/, reason: 'Hạ tầng, CI, triển khai' },
  {
    level: 3,
    test: /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|pnpm-workspace\.yaml|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|go\.(mod|sum)|cargo\.(toml|lock)|turbo\.json|tsconfig[^/]*\.json)$/,
    reason: 'Thư viện phụ thuộc, cấu hình build',
  },
  { level: 3, test: /(^|\/)apps\/(api|desktop|worker|server|backend)\/|(^|\/)(backend|server|core)\//, reason: 'Backend, Desktop, lõi hệ thống' },
  { level: 2, test: /(^|\/)(plugins?|skills?|connectors?|extensions?|integrations?)\/|(^|\/)packages\/sdk\//, reason: 'Plugin, skill, connector, mở rộng' },
  { level: 1, test: /(^|\/)(prompts?|workflows?|agents?)\//, reason: 'Prompt, workflow, agent' },
  { level: 1, test: /(^|\/)(config|configs|settings|locales?|i18n)\/[^/]+\.(json|ya?ml|toml|ini)$/, reason: 'Cấu hình' },
  { level: 1, test: /\.(md|mdx|txt|rst)$|(^|\/)docs?\//, reason: 'Tài liệu' },
];

/** The level a changed file needs, and why. */
export function classifyPath(path: string): { level: DevUpgradeLevel; reason: string } {
  const p = path.toLowerCase().replace(/\\/g, '/');
  for (const r of RULES) if (r.test.test(p)) return { level: r.level, reason: r.reason };
  return { level: 2, reason: 'Mã nguồn ứng dụng' };
}

/** Whether a change touches the approval, release or permission mechanism. */
export function touchesApproval(path: string): boolean {
  return RULES[0]!.test.test(path.toLowerCase().replace(/\\/g, '/'));
}

export interface SecretFinding {
  path: string;
  line: number | null;
  kind: string;
}

const SECRET_PATTERNS: { kind: string; re: RegExp }[] = [
  { kind: 'Khóa riêng (private key)', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'GitHub token', re: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { kind: 'OpenAI/Anthropic key', re: /\bsk-(?:proj-|ant-[a-z0-9]+-)?[A-Za-z0-9_-]{24,}\b/ },
  { kind: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: 'Stripe key', re: /\b[rs]k_live_[A-Za-z0-9]{20,}\b/ },
  { kind: 'Mật khẩu hoặc token ghi thẳng trong mã', re: /\b(api[_-]?key|secret|token|password|passwd|access[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i },
];

const FORBIDDEN_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|id_rsa|id_ed25519|[^/]*\.(pem|key|p12|pfx|jks|keystore))$/i;

/** Values that are clearly not real secrets (placeholders, references to the vault). */
const PLACEHOLDER = /(x{6,}|\*{4,}|<[^>]+>|\$\{|process\.env|changeme|example|placeholder|your[_-]|dummy|test-?test|vault:)/i;

/**
 * Looks for secrets in what a change adds: files that should never be committed, and added lines
 * that look like keys or passwords. Works on a unified diff (git diff), line numbers of the new file.
 */
export function scanSecrets(patch: string): SecretFinding[] {
  const out: SecretFinding[] = [];
  let file: string | null = null;
  let line = 0;
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) {
      file = null;
      continue;
    }
    if (l.startsWith('+++ ')) {
      const p = l.slice(4).trim();
      file = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (file && FORBIDDEN_FILE.test(file)) out.push({ path: file, line: null, kind: 'File bí mật không được đưa vào Git' });
      continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) {
      line = +h[1]!;
      continue;
    }
    if (!file) continue;
    if (l.startsWith('+')) {
      const text = l.slice(1);
      for (const p of SECRET_PATTERNS) {
        const m = p.re.exec(text);
        if (m && !PLACEHOLDER.test(m[0])) {
          out.push({ path: file, line, kind: p.kind });
          break;
        }
      }
      line++;
    } else if (!l.startsWith('-') && !l.startsWith('\\')) line++;
    if (out.length >= 50) break;
  }
  return out;
}

/** The next version after the last one: level 3 raises the minor number, the others the patch. */
export function nextVersion(last: string | null, level: DevUpgradeLevel): string {
  if (!last || !DEV_VERSION_RE.test(last)) return level === 3 ? 'v0.1.0' : 'v0.0.1';
  const [maj, min, pat] = last.slice(1).split('.').map(Number) as [number, number, number];
  return level === 3 ? `v${maj}.${min + 1}.0` : `v${maj}.${min}.${pat + 1}`;
}

/** v1.2.3 > v1.2.0 */
export function compareVersions(a: string, b: string): number {
  const pa = a.slice(1).split('.').map(Number);
  const pb = b.slice(1).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}

/**
 * Why an upgrade cannot be released (empty: it can). A failed security scan or failed tests stop
 * every level. Level 3 also needs an approval given before the release and tests that passed on
 * exactly this code. Levels 1 and 2 can be released by a person who may approve, which counts as
 * the approval.
 */
export function releaseBlockers(u: { status: string; level: DevUpgradeLevel; checks: DevUpgradeCheck[] }): string[] {
  const out: string[] = [];
  if (u.status !== 'review' && u.status !== 'approved') return ['Bản nâng cấp này không còn chờ phát hành'];
  const check = (k: string) => u.checks.find((c) => c.key === k);
  if (check('security')?.status === 'fail') out.push('Kiểm tra bảo mật phát hiện bí mật trong thay đổi');
  if (check('tests')?.status === 'fail') out.push('Kiểm thử trên đúng bản này bị lỗi');
  if (u.level === 3) {
    if (u.status !== 'approved') out.push('Cấp 3 phải được duyệt trước khi phát hành');
    if (check('tests')?.status !== 'ok') out.push('Cấp 3 cần kiểm thử đạt trên đúng bản này');
  }
  return out;
}

/** JSON with sorted keys: the exact bytes a release signature covers. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

/** Release notes: what the upgrade does, what it changed, how it was checked and who approved it. */
export function releaseNotes(r: {
  version: string;
  title: string;
  description: string;
  level: DevUpgradeLevel;
  files: { path: string; state: string }[];
  checks: DevUpgradeCheck[];
  approvedBy: string | null;
  releasedBy: string;
}): string {
  const icon = { ok: '✓', warn: '!', fail: '✗', info: '·' } as const;
  return [
    `${r.version}: ${r.title}`,
    '',
    r.description || '(không có mô tả)',
    '',
    `Cấp ${r.level}. Phát hành bởi ${r.releasedBy}${r.approvedBy ? `, duyệt bởi ${r.approvedBy}` : ''}.`,
    '',
    `File thay đổi (${r.files.length}):`,
    ...r.files.slice(0, 200).map((f) => `- ${f.path} (${f.state})`),
    ...(r.files.length > 200 ? [`- …và ${r.files.length - 200} file khác`] : []),
    '',
    'Kiểm tra:',
    ...r.checks.map((c) => `${icon[c.status]} ${c.label}: ${c.detail}`),
  ]
    .join('\n')
    .slice(0, 19_000);
}
