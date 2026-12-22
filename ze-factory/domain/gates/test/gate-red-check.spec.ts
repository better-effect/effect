import { describe, expect, it } from '@rstest/core';
import { GOOD_PREFLIGHT, WORKTREE, gate } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  CUT_OFF_TAIL,
  E2E_SPEC,
  OUTSIDE_SPEC,
  RED_SPEC,
  failedTasksFooter,
  reportOf,
  stubFailure,
  taskLog,
  timeoutFailure,
} from './support/gate-logs.ts';

const AFFECTED_FILE = `${WORKTREE}/.nx/preflight-logs/affected.log`;
const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const RSTEST = '/work/effect/node_modules/@rstest/core/bin/rstest.js';
const RED_DIFF = 'tools/scripts/test/bench-core-judge.spec.ts\ntools/scripts/bench-core.ts\n';

function redRun(log: string | undefined, rerunCode = 0): Setup {
  return {
    input: { state: 'red', expectedRedFailures: true },
    rules: [
      { match: ['node', RSTEST], output: { code: rerunCode } },
      { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
    ],
    files: log === undefined ? {} : { [AFFECTED_FILE]: log },
    git: { diff: RED_DIFF },
  };
}

function whyOf(result: Awaited<ReturnType<typeof gate>>['result']): string {
  return result.kind === 'follow-up' ? result.why : '';
}

describe('the red check of the group affected: unit tests generated from this BDD description: Given a RED run whose group affected failed, When the gate reads the log of the group, Then a failing spec that the RED commits did not change fails the gate, as the rstest report prints it (GRC-01), a failure only in the RED files passes (GRC-02), a spec that timed out is rerun alone and passes only when every failure of the group timed out (GRC-03, GRC-06), a failed test task with no spec in its log fails the gate (GRC-04), and an empty or cut-off log never passes by silence (GRC-05)', () => {
  it('[GRC-01] a failure of the rstest report in a spec that no RED commit changed fails the gate and names that spec, not the RED spec (valid)', async () => {
    const log = reportOf([stubFailure(RED_SPEC, 1), stubFailure(OUTSIDE_SPEC, 2)]);
    const { result } = await gate(redRun(log));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      `the group affected failed in specs that the RED commits did not change: ${OUTSIDE_SPEC}`,
    );
  });

  it('[GRC-02] failures only in the RED files of the commits pass the gate (valid)', async () => {
    const log = reportOf([stubFailure(RED_SPEC, 1), stubFailure(RED_SPEC, 2)]);
    const { result } = await gate(redRun(log));
    expect(result.kind).toBe('pass');
  });

  it('[GRC-03] the specs of a timeout of the rstest report are rerun alone, and pass the gate when they pass alone and fail it when they fail alone (valid)', async () => {
    const log = reportOf([timeoutFailure(OUTSIDE_SPEC, 1)]);
    const passed = await gate({ ...redRun(log), input: { state: 'green' } });
    expect(passed.result.kind).toBe('pass');
    expect(
      passed.s.exec.calls.some(
        (call) => call.args.includes(OUTSIDE_SPEC) && call.args.includes('run'),
      ),
    ).toBe(true);
    const kept = await gate({ ...redRun(log, 1), input: { state: 'green' } });
    expect(kept.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRC-04] a failed test task whose log names no spec fails the gate and is named in the follow-up, also when a RED spec failed beside it (invalid)', async () => {
    const log = [
      taskLog('tools:test-pr-process', 'error: No such remote origin'),
      taskLog('tools-worker-report:test', stubFailure(RED_SPEC, 1)),
      failedTasksFooter(['tools:test-pr-process', 'tools-worker-report:test']),
    ].join('\n');
    const { result } = await gate(redRun(log));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(
      'the group affected failed in tasks whose log names no failing spec: tools:test-pr-process',
    );
  });

  it('[GRC-05] an empty log, a missing log and a cut-off tail never pass: the follow-up says that no failing spec could be read, or names the spec outside the RED files (exceptional)', async () => {
    const empty = await gate(redRun(''));
    expect(whyOf(empty.result)).toBe('the group affected failed and its log names no failing spec');
    const missing = await gate(redRun(undefined));
    expect(whyOf(missing.result)).toBe(
      'the group affected failed and its log names no failing spec',
    );
    const cut = await gate(redRun(CUT_OFF_TAIL));
    expect(whyOf(cut.result)).toBe(
      `the group affected failed in specs that the RED commits did not change: ${E2E_SPEC}`,
    );
  });

  it('[GRC-06] a timeout never settles the group while another failure stays: a spec that fails on an assertion, a failed test task with no spec and a failed lint task each keep the gate failed, though the timed-out spec passes alone (invalid)', async () => {
    const timeout = timeoutFailure(OUTSIDE_SPEC, 1);
    const logs = [
      reportOf([timeout, stubFailure(RED_SPEC, 2)]),
      [reportOf([timeout]), taskLog('cli:e2e', 'boom'), failedTasksFooter(['cli:e2e'])].join('\n'),
      [reportOf([timeout]), failedTasksFooter(['cli:lint'])].join('\n'),
    ];
    for (const log of logs) {
      const { result } = await gate({ ...redRun(log), input: { state: 'green' } });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    }
  });
});
