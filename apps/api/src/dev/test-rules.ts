import {
  DEV_TEST_LIMITS,
  type DevTestError,
  type DevTestErrorKind,
  type DevTestProfile,
  type DevTestStatus,
  type DevTestStepResult,
} from '@maris/contracts';

/**
 * Error Center (spec Part 28): errors read from what the test steps printed. Recognises the
 * common formats (TypeScript, ESLint, Jest/Vitest, node --test (TAP), pytest and Python tracebacks, and the generic
 * "file:line:col: error"); anything else stays in the step's output.
 */

// Colours and other terminal codes would break the patterns.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const clean = (s: string) => s.replace(ANSI, '').replace(/\r/g, '');
const rel = (f: string) => f.replace(/^\/work\//, '').replace(/^\.\//, '');

export function parseErrors(step: string, output: string): DevTestError[] {
  const out: DevTestError[] = [];
  const seen = new Set<string>();
  const add = (kind: DevTestErrorKind, file: string | null, line: number | null, column: number | null, code: string | null, message: string) => {
    const e = { step, kind, file: file ? rel(file) : null, line, column, code, message: message.trim().slice(0, 500) };
    const key = `${e.file}:${e.line}:${e.column}:${e.message}`;
    if (!e.message || seen.has(key)) return;
    seen.add(key);
    out.push(e);
  };
  const lines = clean(output).split('\n');
  let eslintFile: string | null = null;
  let pyFile: { file: string; line: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    let m: RegExpExecArray | null;
    // TypeScript: src/a.ts(12,5): error TS2322: … and src/a.ts:12:5 - error TS2322: …
    if ((m = /^\s*(?:\S+:\s+)?([^\s(]+\.[cm]?[jt]sx?)\((\d+),(\d+)\): error (TS\d+): (.+)$/.exec(l))) {
      add('compile', m[1]!, +m[2]!, +m[3]!, m[4]!, m[5]!);
      continue;
    }
    if ((m = /^\s*(?:\S+:\s+)?([^\s:]+\.[cm]?[jt]sx?):(\d+):(\d+) - error (TS\d+): (.+)$/.exec(l))) {
      add('compile', m[1]!, +m[2]!, +m[3]!, m[4]!, m[5]!);
      continue;
    }
    // ESLint "stylish": a file name line, then "  12:5  error  message  rule".
    if ((m = /^\s*(?:\S+:\s+)?(\/?[\w@.\-/]+\.(?:[cm]?[jt]sx?|vue|svelte))\s*$/.exec(l))) {
      eslintFile = m[1]!;
      continue;
    }
    if (eslintFile && (m = /^\s*(?:\S+:\s+)?(\d+):(\d+)\s+error\s+(.+?)(?:\s{2,}(\S+))?\s*$/.exec(l))) {
      add('lint', eslintFile, +m[1]!, +m[2]!, m[4] ?? null, m[3]!);
      continue;
    }
    // Jest / Vitest: "● Suite › test" and "FAIL src/a.test.ts".
    if ((m = /^\s*(?:\S+:\s+)?●\s+(.+›.+)$/.exec(l))) {
      const at = lines.slice(i + 1, i + 40).map((x) => /\(?((?:\/work\/)?[\w@.\-/]+\.[cm]?[jt]sx?):(\d+):(\d+)\)?/.exec(clean(x))).find((x) => x && !x[1]!.includes('node_modules'));
      const why = lines.slice(i + 1, i + 12).map((x) => clean(x).trim()).find((x) => x && !x.startsWith('at ') && !x.startsWith('●'));
      add('test', at?.[1] ?? null, at ? +at[2]! : null, at ? +at[3]! : null, null, `${m[1]!.trim()}${why ? `: ${why}` : ''}`);
      continue;
    }
    // TAP (node --test when not on a terminal): "not ok 1 - name", then a YAML block with
    // location, error and stack. A suite that failed because of its tests is not an error itself.
    if ((m = /^\s*not ok \d+ - (.+?)(?:\s+#.*)?$/.exec(l))) {
      const block: string[] = [];
      for (let j = i + 1; j < Math.min(lines.length, i + 80) && !/^\s*\.\.\.\s*$/.test(lines[j]!); j++) block.push(lines[j]!);
      if (block.some((x) => /failureType: '?subtestsFailed/.test(x))) continue;
      // The first frame of the stack in the repository's own code, else the test's location.
      const st = block.findIndex((x) => /^\s*stack:/.test(x));
      const frame = [...(st >= 0 ? block.slice(st) : []), ...block]
        .map((x) => /\(?((?:\/work\/)?[\w@.\-/]+\.[cm]?[jt]sx?):(\d+):(\d+)\)?/.exec(x))
        .find((x) => x && !x[1]!.includes('node_modules') && !x[0].includes('node:'));
      const at = block.findIndex((x) => /^\s*error:/.test(x));
      let why = at >= 0 ? block[at]!.replace(/^\s*error:\s*/, '').replace(/^'(.*)'$/, '$1') : '';
      if (/^[|>]-?$/.test(why)) {
        // A block: its first two lines (e.g. "Expected values to be strictly equal:" and "108 !== 110").
        const pad = /^\s*/.exec(block[at]!)![0].length;
        const body = block.slice(at + 1).filter((x) => !x.trim() || /^\s*/.exec(x)![0].length > pad);
        why = body.map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' ');
      }
      add('test', frame?.[1] ?? null, frame ? +frame[2]! : null, frame ? +frame[3]! : null, null, `${m[1]!.trim()}${why ? `: ${why}` : ''}`);
      continue;
    }
    // pytest: FAILED tests/test_a.py::test_b - AssertionError: …
    if ((m = /^\s*FAILED\s+([^\s:]+\.py)::(\S+)(?:\s+-\s+(.+))?$/.exec(l))) {
      add('test', m[1]!, null, null, null, `${m[2]}${m[3] ? `: ${m[3]}` : ''}`);
      continue;
    }
    // Python traceback: remember the last frame, report it with the exception line.
    if ((m = /^\s*File "([^"]+)", line (\d+)/.exec(l))) {
      if (!m[1]!.includes('site-packages') && !m[1]!.startsWith('<')) pyFile = { file: m[1]!, line: +m[2]! };
      continue;
    }
    if (pyFile && (m = /^(\w+(?:\.\w+)*(?:Error|Exception)): (.+)$/.exec(l))) {
      add('runtime', pyFile.file, pyFile.line, null, m[1]!, m[2]!);
      pyFile = null;
      continue;
    }
    // Generic compilers: file:12:5: error: message
    if ((m = /^\s*([\w@.\-/]+\.\w+):(\d+):(\d+):\s*(?:fatal )?error:?\s+(.+)$/.exec(l))) {
      add('compile', m[1]!, +m[2]!, +m[3]!, null, m[4]!);
      continue;
    }
    if (out.length >= DEV_TEST_LIMITS.maxErrors) break;
  }
  return out.slice(0, DEV_TEST_LIMITS.maxErrors);
}

/** All errors of a run, step by step; a failing step with no recognisable error gets one entry. */
export function runErrors(steps: DevTestStepResult[]): DevTestError[] {
  const all: DevTestError[] = [];
  for (const s of steps) {
    if (s.skipped) continue;
    const failed = s.exitCode !== 0;
    const found = failed ? (s.phase === 'demo' ? demoErrors(s.name, s.output) : parseErrors(s.name, s.output)) : [];
    all.push(...found);
    if (failed && !found.length) {
      const last = clean(s.output).trim().split('\n').filter(Boolean).slice(-1)[0] ?? '';
      all.push({
        step: s.name,
        kind: 'other',
        file: null,
        line: null,
        column: null,
        code: s.timedOut ? 'TIMEOUT' : s.exitCode == null ? null : `EXIT_${s.exitCode}`,
        message: s.timedOut ? 'Quá thời gian cho phép' : last.slice(0, 500) || `Thoát với mã ${s.exitCode ?? '?'}`,
      });
    }
    if (all.length >= DEV_TEST_LIMITS.maxErrors) break;
  }
  return all.slice(0, DEV_TEST_LIMITS.maxErrors);
}

/**
 * The DEMO step's report has one line per page ("/path: 200", "/path: 500", "/path: - (ECONNREFUSED)")
 * and says when the application never answered: each bad page is one error.
 */
export function demoErrors(step: string, output: string): DevTestError[] {
  const out: DevTestError[] = [];
  const err = (code: string | null, message: string) =>
    out.push({ step, kind: 'runtime', file: null, line: null, column: null, code, message: message.slice(0, 500) });
  for (const l of clean(output).split('\n')) {
    if (l.startsWith('Ứng dụng không trả lời')) err('DEMO_NOT_READY', l.trim());
    const m = /^(\/\S*): (\d{3}|-)(?: \((.+)\))?$/.exec(l.trim());
    if (!m) continue;
    const status = m[2] === '-' ? null : Number(m[2]);
    if (status !== null && status < 400 && !m[3]) continue;
    err(status ? `HTTP_${status}` : 'DEMO_PAGE', `Trang ${m[1]}: ${status ? `HTTP ${status}` : 'không trả lời'}${m[3] ? ` (${m[3]})` : ''}`);
  }
  return out;
}

/** Passed when every step that ran exited with 0. */
export function runStatus(steps: DevTestStepResult[]): DevTestStatus {
  const ran = steps.filter((s) => !s.skipped);
  if (!ran.length) return 'error';
  const bad = ran.find((s) => s.exitCode !== 0);
  if (!bad) return 'passed';
  // Starting services or the set-up failing is "could not run"; a step (or the DEMO) failing is a test failure.
  return bad.phase === 'step' || bad.phase === 'demo' ? 'failed' : 'error';
}

/** The worker job's time limit: every step at its limit, plus time for images and services. */
export function jobTimeoutSec(p: DevTestProfile): number {
  // Build DEMO: the first pull of the browser image, waiting for the app, two minutes a page.
  const demo = p.demo ? 30 * 60 + p.demo.readySeconds + p.demo.pages.length * 120 : 0;
  return Math.min(4 * 3600 + (p.demo ? 3600 : 0), (p.steps.length + (p.setup ? 1 : 0)) * p.stepMinutes * 60 + 15 * 60 + demo);
}

/** For the coding AI: one line per step, the errors, and the end of the first failing step. */
export function testSummary(status: DevTestStatus, steps: DevTestStepResult[], errors: DevTestError[], note: string | null): string {
  const parts = [`Kết quả kiểm thử: ${status}${note ? ` (${note})` : ''}`];
  for (const s of steps)
    parts.push(`- ${s.name}: ${s.skipped ? 'bỏ qua' : s.timedOut ? 'quá giờ' : s.exitCode === 0 ? 'đạt' : `lỗi (mã ${s.exitCode ?? '?'})`}, ${Math.round(s.durationMs / 1000)} giây`);
  if (errors.length) {
    parts.push('Lỗi đọc được:');
    for (const e of errors.slice(0, 40))
      parts.push(`- [${e.step}] ${e.file ? `${e.file}${e.line ? `:${e.line}${e.column ? `:${e.column}` : ''}` : ''} ` : ''}${e.code ? `${e.code} ` : ''}${e.message}`);
  }
  const bad = steps.find((s) => !s.skipped && s.exitCode !== 0);
  if (bad) parts.push(`Cuối phần in ra của bước "${bad.name}":`, clean(bad.output).slice(-6000));
  return parts.join('\n');
}
