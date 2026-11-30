import { DEV_TEST_PROFILE_NODE, type DevTestStepResult } from '@maris/contracts';
import { coderSystemPrompt, parseAction } from './coding-rules';
import { demoErrors, jobTimeoutSec, parseErrors, runErrors, runStatus, testSummary } from './test-rules';

const step = (name: string, exitCode: number | null, output = '', extra: Partial<DevTestStepResult> = {}): DevTestStepResult => ({
  name,
  phase: 'step',
  exitCode,
  timedOut: false,
  skipped: false,
  durationMs: 1000,
  output,
  truncated: false,
  ...extra,
});

describe('Error Center: reading errors from what the steps printed', () => {
  it('reads TypeScript errors in both formats', () => {
    const out = [
      'src/a.ts(12,5): error TS2322: Type \'string\' is not assignable to type \'number\'.',
      '\u001b[96m/work/apps/api/src/b.ts\u001b[0m:\u001b[93m3\u001b[0m:\u001b[93m9\u001b[0m - \u001b[91merror\u001b[0m TS2304: Cannot find name \'x\'.',
      '@maris/api:typecheck: src/c.tsx(1,1): error TS1005: \';\' expected.',
    ].join('\n');
    expect(parseErrors('Build', out)).toEqual([
      { step: 'Build', kind: 'compile', file: 'src/a.ts', line: 12, column: 5, code: 'TS2322', message: "Type 'string' is not assignable to type 'number'." },
      { step: 'Build', kind: 'compile', file: 'apps/api/src/b.ts', line: 3, column: 9, code: 'TS2304', message: "Cannot find name 'x'." },
      { step: 'Build', kind: 'compile', file: 'src/c.tsx', line: 1, column: 1, code: 'TS1005', message: "';' expected." },
    ]);
  });

  it('reads ESLint, Jest and pytest output, and Python tracebacks', () => {
    const eslint = ['/work/src/app.ts', '  4:10  error  \'y\' is defined but never used  @typescript-eslint/no-unused-vars', '  5:1   warning  Unexpected console  no-console', ''].join('\n');
    expect(parseErrors('Lint', eslint)).toEqual([
      { step: 'Lint', kind: 'lint', file: 'src/app.ts', line: 4, column: 10, code: '@typescript-eslint/no-unused-vars', message: "'y' is defined but never used" },
    ]);
    const jest = [
      ' FAIL  src/price.spec.ts',
      '  ● price › adds the tax',
      '',
      '    expect(received).toBe(expected)',
      '',
      '      at Object.<anonymous> (/work/node_modules/expect/build/index.js:1:1)',
      '      at Object.<anonymous> (/work/src/price.spec.ts:7:21)',
    ].join('\n');
    expect(parseErrors('Test', jest)).toEqual([
      { step: 'Test', kind: 'test', file: 'src/price.spec.ts', line: 7, column: 21, code: null, message: 'price › adds the tax: expect(received).toBe(expected)' },
    ]);
    const py = [
      'FAILED tests/test_cart.py::test_total - AssertionError: assert 3 == 4',
      'Traceback (most recent call last):',
      '  File "/usr/lib/python3.12/site-packages/x.py", line 1, in <module>',
      '  File "/work/app/main.py", line 42, in run',
      'ValueError: bad value',
    ].join('\n');
    expect(parseErrors('Test', py)).toEqual([
      { step: 'Test', kind: 'test', file: 'tests/test_cart.py', line: null, column: null, code: null, message: 'test_total: AssertionError: assert 3 == 4' },
      { step: 'Test', kind: 'runtime', file: 'app/main.py', line: 42, column: null, code: 'ValueError', message: 'bad value' },
    ]);
    const tap = [
      'TAP version 13',
      '# Subtest: giá',
      '    not ok 1 - cộng thuế 10%',
      '      ---',
      "      location: '/work/test/price.test.js:4:1'",
      "      failureType: 'testCodeFailure'",
      '      error: |-',
      '        Expected values to be strictly equal:',
      '        ',
      '        108 !== 110',
      '      stack: |-',
      '        TestContext.<anonymous> (/work/test/price.test.js:5:10)',
      '        Test.runInAsyncScope (node:async_hooks:214:14)',
      '      ...',
      'not ok 1 - giá',
      '  ---',
      "  failureType: 'subtestsFailed'",
      "  error: '1 subtest failed'",
      '  ...',
    ].join('\n');
    expect(parseErrors('Test', tap)).toEqual([
      { step: 'Test', kind: 'test', file: 'test/price.test.js', line: 5, column: 10, code: null, message: 'cộng thuế 10%: Expected values to be strictly equal: 108 !== 110' },
    ]);
    expect(parseErrors('Build', 'main.c:3:5: error: unknown type name ‘foo’')).toEqual([
      { step: 'Build', kind: 'compile', file: 'main.c', line: 3, column: 5, code: null, message: 'unknown type name ‘foo’' },
    ]);
    // The same error printed twice is one error.
    expect(parseErrors('B', 'src/a.ts(1,1): error TS1: x\nsrc/a.ts(1,1): error TS1: x')).toHaveLength(1);
  });

  it('gives a failing step with nothing recognisable one entry, and ignores passing steps', () => {
    const errs = runErrors([
      step('Build', 0, 'src/a.ts(1,1): error TS1: printed but the step passed'),
      step('Test', 1, 'lots of text\nSegmentation fault\n'),
      step('Slow', null, 'started', { timedOut: true }),
      step('Never', null, '', { skipped: true }),
    ]);
    expect(errs).toEqual([
      { step: 'Test', kind: 'other', file: null, line: null, column: null, code: 'EXIT_1', message: 'Segmentation fault' },
      { step: 'Slow', kind: 'other', file: null, line: null, column: null, code: 'TIMEOUT', message: 'Quá thời gian cho phép' },
    ]);
  });
});

describe('Test Center rules', () => {
  it('tells passed, failed (a step) and error (could not run) apart', () => {
    expect(runStatus([step('a', 0), step('b', 0)])).toBe('passed');
    expect(runStatus([step('a', 0), step('b', 2), step('c', null, '', { skipped: true })])).toBe('failed');
    expect(runStatus([step('Chuẩn bị', 1, '', { phase: 'services' })])).toBe('error');
    expect(runStatus([step('Cài đặt', 1, '', { phase: 'setup' })])).toBe('error');
    expect(runStatus([])).toBe('error');
  });

  it('gives the job time for every step at its limit, within four hours', () => {
    expect(jobTimeoutSec({ ...DEV_TEST_PROFILE_NODE, setup: 'x', steps: [{ name: 'a', command: 'a' }], stepMinutes: 10 })).toBe(2 * 600 + 900);
    expect(jobTimeoutSec({ ...DEV_TEST_PROFILE_NODE, steps: Array(10).fill({ name: 'a', command: 'a' }), stepMinutes: 60 })).toBe(4 * 3600);
  });

  it('sums a run up for the coding AI with the errors and the end of the failing step', () => {
    const s = testSummary('failed', [step('Build', 0), step('Test', 1, `${'x'.repeat(10_000)}TAIL`)], [{ step: 'Test', kind: 'test', file: 'a.ts', line: 3, column: null, code: null, message: 'boom' }], null);
    expect(s).toContain('Kết quả kiểm thử: failed');
    expect(s).toContain('- Build: đạt');
    expect(s).toContain('- Test: lỗi (mã 1)');
    expect(s).toContain('- [Test] a.ts:3 boom');
    expect(s.endsWith('TAIL')).toBe(true);
    expect(s.length).toBeLessThan(7000);
  });

  it('offers the coding AI the test action only when it may run the tests', () => {
    expect(parseAction('{"action":"test","thought":"chạy"}')).toMatchObject({ ok: true, value: { action: 'test' } });
    const base = { branch: 'maris/x', baseBranch: 'main', maxSteps: 10, docs: [] };
    expect(coderSystemPrompt({ ...base, canTest: true })).toContain('"action": "test"');
    expect(coderSystemPrompt({ ...base, canTest: false })).not.toContain('"action": "test"');
    expect(coderSystemPrompt(base)).toContain('Bạn không chạy lệnh');
  });
});

describe('Build DEMO', () => {
  const st = (phase: DevTestStepResult['phase'], exitCode: number | null): DevTestStepResult => ({
    name: phase,
    phase,
    exitCode,
    timedOut: false,
    skipped: false,
    durationMs: 1,
    output: '',
    truncated: false,
  });
  it('fails the run when the DEMO fails, like a step', () => {
    expect(runStatus([st('step', 0), st('demo', 1)])).toBe('failed');
    expect(runStatus([st('step', 0), st('demo', 0)])).toBe('passed');
  });
  it('reads each broken page as an error', () => {
    const out = 'Ứng dụng đã chạy\n/: 200\n/a: 500\n/b: - (ECONNREFUSED)\n/c: 200 (Không chụp được trang)\n--- Nhật ký ứng dụng ---\n/x: 999 nope';
    expect(demoErrors('Build DEMO', out).map((e) => [e.code, e.message])).toEqual([
      ['HTTP_500', 'Trang /a: HTTP 500'],
      ['DEMO_PAGE', 'Trang /b: không trả lời (ECONNREFUSED)'],
      ['HTTP_200', 'Trang /c: HTTP 200 (Không chụp được trang)'],
    ]);
    expect(demoErrors('Build DEMO', 'Ứng dụng không trả lời sau 120 giây (ECONNREFUSED)')[0]).toMatchObject({ code: 'DEMO_NOT_READY', kind: 'runtime' });
  });
  it('gives the DEMO time on top of the steps', () => {
    const base = { ...DEV_TEST_PROFILE_NODE, setup: null, steps: [{ name: 'a', command: 'a' }], stepMinutes: 10 };
    expect(jobTimeoutSec({ ...base, demo: { command: 'x', port: 3000, pages: ['/', '/a'], readySeconds: 60 } }) - jobTimeoutSec(base)).toBe(1800 + 60 + 240);
  });
});
