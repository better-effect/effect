import { describe, expect, it } from '@rstest/core';
import { parseBenchArgs } from '../src/bench-command.ts';
import { fenceCheck } from '../src/polish.ts';

const RUNS_MESSAGE = 'Option --runs needs a whole number of at least 1.';
const ENTRY_MESSAGE = 'Option --entry needs a source file path, for example --entry src/app.ts.';

describe('parseBenchArgs', () => {
  it('reads defaults and every option in any order', () => {
    const none = parseBenchArgs([]);
    expect(none.ok && none.options.gate).toBe(false);
    expect(none.ok && 'entry' in none.options).toBe(false);
    const all = parseBenchArgs(['--entry', 'a.ts', '--gate', '--runs', '4']);
    expect(all.ok && all.options).toStrictEqual({ runs: 4, gate: true, entry: 'a.ts' });
  });

  it.each([[['--runs']], [['--runs', '0']], [['--runs', '1.5']], [['--runs', 'x']]])(
    'rejects a bad --runs value %j',
    (args) => {
      expect(parseBenchArgs(args)).toStrictEqual({ ok: false, message: RUNS_MESSAGE });
    },
  );

  it.each([[['--entry']], [['--entry', '']], [['--entry', '--gate']]])(
    'rejects a bad --entry value %j',
    (args) => {
      expect(parseBenchArgs(args)).toStrictEqual({ ok: false, message: ENTRY_MESSAGE });
    },
  );

  it('rejects an unknown option and names it', () => {
    expect(parseBenchArgs(['--nope'])).toStrictEqual({
      ok: false,
      message:
        'Unknown option: --nope. Usage: better-effect bench [--runs <n>] [--gate] [--entry <path>]',
    });
  });
});

describe('fenceCheck', () => {
  const dir = 'be-migration';
  const reason = 'tied to the old library internals (marked by the codemod)';

  it('flags each fence violation with its message', () => {
    const report = fenceCheck(
      [
        { file: 'be-migration/x.json', before: 'a', after: 'b' },
        { file: 'a.spec.ts', before: 'expect(1)' },
        { file: 'b.spec.ts', before: 'it("a", () => {})', after: 'it.skip("a", () => {})' },
        { file: 'c.spec.ts', before: 'expect(a).toBe(1)', after: 'expect(a).toBeTruthy()' },
        { file: 'src/app.ts', before: 'x', after: 'y' },
      ],
      new Set(),
      dir,
    );
    expect(report.violations).toStrictEqual([
      'be-migration/x.json: edit under the report folder be-migration',
      'a.spec.ts: test file deleted',
      'b.spec.ts: test skipped or marked todo',
      'c.spec.ts: matcher loosened',
      'c.spec.ts: assertion removed or changed',
    ]);
    expect(report.assertionsRemoved).toBe(true);
    expect(report.testsRewritten).toStrictEqual([]);
  });

  it('records marked tests as rewritten and rejects unmarked ones', () => {
    const marked = new Set(['m.spec.ts', 'n.spec.ts']);
    const report = fenceCheck(
      [
        { file: 'm.spec.ts', before: 'expect(1)', after: 'nothing' },
        { file: 'n.spec.ts', before: 'expect(1)', after: 'expect(1) // renamed' },
        { file: 'o.spec.ts', before: 'expect(1)', after: 'nothing' },
      ],
      marked,
      dir,
    );
    expect(report.testsRewritten).toStrictEqual([
      { file: 'm.spec.ts', testId: 'm.spec.ts', reason },
      { file: 'n.spec.ts', testId: 'n.spec.ts', reason },
    ]);
    expect(report.violations).toStrictEqual(['o.spec.ts: assertion removed or changed']);
  });
});
