import type { DevChange, DevCommit, DevDiffFile } from '@maris/contracts';

/** Thrown when a path given by a person (or later an AI) is not a safe path inside a workspace. */
export class DevPathError extends Error {}

/**
 * Normalises a workspace-relative path: forward slashes, no leading slash, no "." or ".."
 * segments, nothing inside ".git", no control characters. "" is the workspace root.
 */
export function cleanPath(raw: string): string {
  if (/[\0-\x1f\x7f]/.test(raw)) throw new DevPathError('Đường dẫn chứa ký tự không hợp lệ');
  const parts = raw.replace(/\\/g, '/').split('/').filter((p) => p !== '' && p !== '.');
  for (const p of parts) {
    if (p === '..') throw new DevPathError('Đường dẫn không được ra ngoài thư mục làm việc');
    if (p.toLowerCase() === '.git') throw new DevPathError('Không được đọc hay sửa thư mục .git');
    if (/^[A-Za-z]:$/.test(p)) throw new DevPathError('Đường dẫn phải là đường dẫn tương đối');
    if (p.length > 255) throw new DevPathError('Tên file quá dài');
  }
  return parts.join('/');
}

/** The branch of a new workspace: maris/<words of the title>-<short id>. */
export function workspaceBranch(title: string, id: string): string {
  const words = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  const short = id.replace(/-/g, '').slice(-8);
  return `maris/${words ? `${words}-` : ''}${short}`;
}

/** Hides a token someone pasted into an address (https://user:token@host/...). */
export function safeRemote(url: string): string {
  try {
    const u = new URL(url);
    u.username = '';
    u.password = '';
    return u.toString();
  } catch {
    return url;
  }
}

/** git status --porcelain=v1 -z (with --untracked-files=all). */
export function parseStatus(out: string): DevChange[] {
  const items = out.split('\0');
  const changes: DevChange[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.length < 4) continue;
    const x = item[0]!;
    const y = item[1]!;
    const path = item.slice(3);
    if (x === 'R' || x === 'C') {
      i++; // the old path follows
      changes.push({ path, state: 'renamed' });
    } else if (x === '?' || x === 'A' || y === 'A') changes.push({ path, state: 'added' });
    else if (x === 'D' || y === 'D') changes.push({ path, state: 'deleted' });
    else changes.push({ path, state: 'modified' });
  }
  return changes;
}

const SEP = '\x1f';
export const LOG_FORMAT = `%H${SEP}%an${SEP}%aI${SEP}%s`;

/** git log --format=LOG_FORMAT, one commit per line. */
export function parseLog(out: string): DevCommit[] {
  return out
    .split('\n')
    .filter((l) => l.includes(SEP))
    .map((l) => {
      const [sha, author, at, ...msg] = l.split(SEP);
      return { sha: sha!, author: author!, at: at!, message: msg.join(SEP) };
    });
}

/**
 * Splits `git diff --no-color` output into files. Numbers of added and removed lines come from
 * the hunks, so one diff command is enough.
 */
export function parseDiff(out: string): DevDiffFile[] {
  const files: DevDiffFile[] = [];
  const chunks = out.split(/^(?=diff --git )/m).filter((c) => c.startsWith('diff --git '));
  for (const chunk of chunks) {
    const lines = chunk.split('\n');
    let oldPath: string | null = null;
    let newPath: string | null = null;
    let state: DevDiffFile['state'] = 'modified';
    let binary = false;
    let additions = 0;
    let deletions = 0;
    let inHunk = false;
    for (const line of lines) {
      if (!inHunk) {
        if (line.startsWith('new file mode')) state = 'added';
        else if (line.startsWith('deleted file mode')) state = 'deleted';
        else if (line.startsWith('rename from ')) {
          state = 'renamed';
          oldPath = line.slice('rename from '.length);
        } else if (line.startsWith('rename to ')) newPath = line.slice('rename to '.length);
        else if (line.startsWith('--- ') && line !== '--- /dev/null') oldPath ??= stripPrefix(line.slice(4));
        else if (line.startsWith('+++ ') && line !== '+++ /dev/null') newPath = stripPrefix(line.slice(4));
        else if (line.startsWith('Binary files ')) binary = true;
        else if (line.startsWith('@@')) inHunk = true;
        continue;
      }
      if (line.startsWith('+')) additions++;
      else if (line.startsWith('-')) deletions++;
    }
    if (!newPath || !oldPath) {
      // Binary or mode-only changes have no ---/+++ lines: read the names from the header.
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(lines[0]!);
      if (m) {
        oldPath ??= m[1]!;
        newPath ??= m[2]!;
      }
    }
    const path = (state === 'deleted' ? oldPath : newPath) ?? oldPath ?? '';
    files.push({
      path,
      oldPath: state === 'renamed' ? oldPath : null,
      state,
      additions,
      deletions,
      binary,
      patch: binary ? '' : chunk.replace(/\n$/, ''),
    });
  }
  return files;
}

function stripPrefix(p: string): string {
  const unquoted = p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1) : p;
  return unquoted.replace(/^[ab]\//, '');
}

/** git grep -n -I -F --null output: path\0line\0text. */
export function parseGrep(out: string, limit: number): { hits: { path: string; line: number; text: string }[]; truncated: boolean } {
  const hits: { path: string; line: number; text: string }[] = [];
  let truncated = false;
  for (const l of out.split('\n')) {
    if (!l) continue;
    const [path, line, ...rest] = l.split('\0');
    if (!path || !line) continue;
    if (hits.length >= limit) {
      truncated = true;
      break;
    }
    hits.push({ path, line: Number(line), text: rest.join('\0').slice(0, 300) });
  }
  return { hits, truncated };
}

/** A byte buffer that is probably not text (has a NUL in its first 8 kB, as Git decides). */
export function looksBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8000).includes(0);
}
