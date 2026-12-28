import { describe, expect, it } from '@rstest/core';
import type { ExecRule } from '@better-effect/zf-testkit';
import { GOOD_PREFLIGHT, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  RSTEST_BIN,
  assertion,
  failedTasksFooter,
  passReportOf,
  reportOf,
  rerunRule,
  taskLog,
  timeout,
} from './support/gate-logs.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const ONE = 'test/slow.spec.ts';
const TWO = 'test/slow2.spec.ts';
const BASE = [RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false'];

function togetherRule(output: { readonly code: number; readonly stdout: string }): ExecRule {
  return { match: ['node', ...BASE, ONE, TWO], output };
}

function twoSlow(rules: readonly ExecRule[]): Setup {
  const log =
    taskLog('tools:test', reportOf([timeout(ONE), timeout(TWO)])) +
    failedTasksFooter(['tools:test']);
  return {
    rules: [...rules, { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } }],
    files: { [AFFECTED_FILE]: log },
  };
}

function rerunsOf(made: Awaited<ReturnType<typeof gate>>): readonly (readonly string[])[] {
  return made.s.exec.calls
    .filter((call) => call.args[0] === RSTEST_BIN)
    .map((call) => call.args.slice(4));
}

function groupFailing(tests: number): string {
  return reportOf([assertion(TWO)]).replace(
    '"failedFiles": 1',
    `"testFiles": ${String(tests)}, "failedFiles": 1`,
  );
}

describe('the rerun of outside specs in one command: unit tests generated from this BDD description: Given two specs of one package that timed out in the group affected, When the gate reruns them, Then it runs both in one command first, and both pass with that one run (GRG-01), only the spec that fails in the group run runs alone again and only a spec that fails alone is named (GRG-02, GRG-03), and a group run that cannot be read, or that does not cover every file, falls back to one run per spec (GRG-04, GRG-05)', () => {
  it('[GRG-01] two specs that pass together are cleared with one command (valid)', async () => {
    const made = await gate(twoSlow([togetherRule({ code: 0, stdout: passReportOf([ONE, TWO]) })]));
    expect(made.result.kind).toBe('pass');
    expect(rerunsOf(made)).toStrictEqual([[ONE, TWO]]);
  });

  it('[GRG-02] a spec that fails in the group run runs alone again, and a spec that passed in it does not, so the gate passes when the lone run passes (valid)', async () => {
    const made = await gate(
      twoSlow([togetherRule({ code: 1, stdout: groupFailing(2) }), rerunRule([TWO], 'pass')]),
    );
    expect(made.result.kind).toBe('pass');
    expect(rerunsOf(made)).toStrictEqual([[ONE, TWO], [TWO]]);
  });

  it('[GRG-03] a spec that fails in the group run and fails alone again is the only name in the follow-up (invalid)', async () => {
    const made = await gate(
      twoSlow([togetherRule({ code: 1, stdout: groupFailing(2) }), rerunRule([TWO], 'fail')]),
    );
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(made.result)).toContain('slow2.spec.ts');
    expect(whyOf(made.result)).not.toContain('slow.spec.ts');
    expect(rerunsOf(made)).toStrictEqual([[ONE, TWO], [TWO]]);
  });

  it('[GRG-04] a group run that prints no report falls back to one run for each spec (exceptional)', async () => {
    const made = await gate(
      twoSlow([
        togetherRule({ code: 0, stdout: 'nothing readable' }),
        rerunRule([ONE], 'pass'),
        rerunRule([TWO], 'pass'),
      ]),
    );
    expect(made.result.kind).toBe('pass');
    expect(rerunsOf(made)).toStrictEqual([[ONE, TWO], [ONE], [TWO]]);
  });

  it('[GRG-05] a failing group run that does not count every file runs each spec alone (exceptional)', async () => {
    const made = await gate(
      twoSlow([
        togetherRule({ code: 1, stdout: groupFailing(1) }),
        rerunRule([ONE], 'pass'),
        rerunRule([TWO], 'pass'),
      ]),
    );
    expect(made.result.kind).toBe('pass');
    expect(rerunsOf(made)).toStrictEqual([[ONE, TWO], [ONE], [TWO]]);
  });
});
