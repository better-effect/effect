/*
Feature: argument parsing and fence checks keep their behaviour while their functions are split (T-1364)
  As a maintainer who splits long functions into small helpers
  I want every branch of bench argument parsing and of the polish fence check pinned
  So that the refactor changes no message, no violation text and no rewritten-test record

  Scenario: bench arguments
    Given no arguments, then the default run count, no gate and no entry
    When --gate, --runs 4 and --entry a.ts are given in any order
    Then they are all read
    But --runs with a missing, zero, fractional or text value is a usage error
    And --entry with nothing, an empty value or another option is a usage error
    And an unknown option is a usage error that names it

  Scenario: fence check
    Given changes under the report folder, a deleted test, a skipped test, a loosened matcher
    Then each is a violation with its message
    And a non-test file is ignored
    And a marked test that lost an assertion is recorded as rewritten
    And a marked test with a changed body but the same assertions is recorded as rewritten
    And an unmarked test that lost an assertion is a violation

Unit tests are generated from this BDD description.
*/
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
    expect(all.ok && all.options).toEqual({ runs: 4, gate: true, entry: 'a.ts' });
  });

  it.each([[['--runs']], [['--runs', '0']], [['--runs', '1.5']], [['--runs', 'x']]])(
    'rejects a bad --runs value %j',
    (args) => {
      expect(parseBenchArgs(args)).toEqual({ ok: false, message: RUNS_MESSAGE });
    },
  );

  it.each([[['--entry']], [['--entry', '']], [['--entry', '--gate']]])(
    'rejects a bad --entry value %j',
    (args) => {
      expect(parseBenchArgs(args)).toEqual({ ok: false, message: ENTRY_MESSAGE });
    },
  );

  it('rejects an unknown option and names it', () => {
    expect(parseBenchArgs(['--nope'])).toEqual({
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
    expect(report.violations).toEqual([
      'be-migration/x.json: edit under the report folder be-migration',
      'a.spec.ts: test file deleted',
      'b.spec.ts: test skipped or marked todo',
      'c.spec.ts: matcher loosened',
      'c.spec.ts: assertion removed or changed',
    ]);
    expect(report.assertionsRemoved).toBe(true);
    expect(report.testsRewritten).toEqual([]);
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
    expect(report.testsRewritten).toEqual([
      { file: 'm.spec.ts', testId: 'm.spec.ts', reason },
      { file: 'n.spec.ts', testId: 'n.spec.ts', reason },
    ]);
    expect(report.violations).toEqual(['o.spec.ts: assertion removed or changed']);
  });
});
