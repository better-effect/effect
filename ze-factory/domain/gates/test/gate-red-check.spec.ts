import { describe, expect, it } from '@rstest/core';
import { GOOD_PREFLIGHT, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  CUT_OFF_TAIL,
  E2E_SPEC,
  GRAPH,
  GRAPH_FILE,
  OUTSIDE_REPO,
  OUTSIDE_SPEC,
  RED_SPEC,
  ROOT,
  assertion,
  failedTasksFooter,
  reportOf,
  rerunRule,
  stub,
  taskLog,
  timeout,
} from './support/gate-logs.ts';
import type { Failure, ReportOptions } from './support/gate-logs.ts';
import { rstestFixture } from './support/rstest-fixtures.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const RSTEST = '/work/effect/node_modules/@rstest/core/bin/rstest.js';
const RED_DIFF = 'tools/scripts/test/bench-core-judge.spec.ts\ntools/scripts/bench-core.ts\n';
const UNREAD = 'the group affected failed and its log names no failing spec';
const UNREAD_TASK =
  'the group affected failed in tasks whose log names no failing spec: tools:test';
const OUTSIDE_WHY = `the group affected failed in specs that the RED commits did not change: ${OUTSIDE_REPO}`;

function redRun(log: string | undefined, rerunCode = 0, rerunSpec = OUTSIDE_SPEC): Setup {
  return {
    input: { state: 'red', expectedRedFailures: true },
    rules: [
      rerunRule([rerunSpec], rerunCode === 0 ? 'pass' : 'fail'),
      { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
    ],
    files: {
      [GRAPH_FILE]: GRAPH,
      ...(log === undefined ? {} : { [AFFECTED_FILE]: log }),
    },
    git: { diff: RED_DIFF },
  };
}

function greenRun(log: string, rerunCode = 0, rerunSpec = OUTSIDE_SPEC): Setup {
  return { ...redRun(log, rerunCode, rerunSpec), input: { state: 'green' } };
}

function taskOf(
  task: string,
  failures: readonly Failure[],
  options: ReportOptions = {},
  notRun: readonly string[] = [],
): string {
  return taskLog(task, reportOf(failures, options)) + failedTasksFooter([task], notRun);
}

function rerunsOf(
  made: Awaited<ReturnType<typeof gate>>,
): readonly { args: readonly string[]; cwd?: string }[] {
  return made.s.exec.calls.filter((call) => call.command === 'node' && call.args[0] === RSTEST);
}

describe('the red check of the group affected: unit tests generated from this BDD description: Given a RED run whose group affected failed, When the gate reads the log of the group, Then a failing spec that the RED commits did not change fails the gate, also after the first 50 failures of the report and also with the same short path in another package (GRC-01, GRC-02, GRC-07, GRC-08, GRC-09), a failure that the gate cannot read fails it (GRC-05, GRC-06, GRC-10), a task that is no test fails it unless the lint, typecheck or build gate owns it (GRC-11), only an outside spec that timed out is rerun, alone, in the folder of its package (GRC-03, GRC-04, GRC-12), and a log with no md report is a fault of the runner (GRC-16)', () => {
  it('[GRC-01] a failure of the rstest report in a spec that no RED commit changed fails the gate and names that spec, not the RED spec (valid)', async () => {
    const log = taskOf('tools:test', [stub(RED_SPEC), assertion(OUTSIDE_SPEC)]);
    const { result } = await gate(redRun(log));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(OUTSIDE_WHY);
  });

  it('[GRC-02] failures only in the RED files of the commits pass the gate (valid)', async () => {
    const log = taskOf('tools:test', [stub(RED_SPEC), stub(RED_SPEC, '[BB-02] passes a count')]);
    const { result } = await gate(redRun(log));
    expect(result.kind).toBe('pass');
  });

  it('[GRC-03] an outside spec that only timed out is rerun alone in the folder of its package with the path of the report, passes the gate when it passes alone, fails it when it fails alone, and a RED spec is never rerun (valid)', async () => {
    const log = taskOf('tools:test', [stub(RED_SPEC), timeout(OUTSIDE_SPEC)]);
    const passed = await gate(redRun(log));
    expect(passed.result.kind).toBe('pass');
    const calls = rerunsOf(passed);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      args: [RSTEST, 'run', '--reporter=md', '--passWithNoTests=false', OUTSIDE_SPEC],
      cwd: `${ROOT}/tools`,
    });
    expect(passed.s.exec.calls.some((call) => call.args.includes(RED_SPEC))).toBe(false);
    const kept = await gate(redRun(log, 1));
    expect(whyOf(kept.result)).toBe(OUTSIDE_WHY);
  });

  it('[GRC-04] a timed-out spec of an e2e task is rerun in its package with the e2e config (valid)', async () => {
    const log = taskOf('cli:e2e', [timeout(E2E_SPEC)], { cwd: `${ROOT}/packages/cli` });
    const made = await gate(greenRun(log, 0, E2E_SPEC));
    expect(made.result.kind).toBe('pass');
    expect(rerunsOf(made)[0]).toMatchObject({
      args: [
        RSTEST,
        'run',
        '--reporter=md',
        '--passWithNoTests=false',
        '--config',
        'rstest.e2e.config.ts',
        E2E_SPEC,
      ],
      cwd: `${ROOT}/packages/cli`,
    });
  });

  it('[GRC-05] a failed test task that has no section of its own, or whose section names no spec, fails the gate and is named, also when a RED spec failed beside it (invalid)', async () => {
    const bare = [
      taskLog('tools-worker-report:test', reportOf([stub(RED_SPEC)])),
      failedTasksFooter(['tools-worker-report:test', 'tools:test-pr-process']),
    ].join('\n');
    const bareResult = await gate(redRun(bare));
    expect(whyOf(bareResult.result)).toBe(
      'the group affected failed in tasks whose log names no failing spec: tools:test-pr-process',
    );
    const noSpec = [
      taskLog('tools:test-pr-process', 'error: No such remote origin'),
      taskLog('tools-worker-report:test', reportOf([stub(RED_SPEC)])),
      failedTasksFooter(['tools:test-pr-process', 'tools-worker-report:test']),
    ].join('\n');
    const noSpecResult = await gate(redRun(noSpec));
    expect(whyOf(noSpecResult.result)).toBe(
      'the group affected failed in tasks whose log names no failing spec: tools:test-pr-process',
    );
  });

  it('[GRC-06] an empty log, a missing log and a cut-off tail never pass (exceptional)', async () => {
    const empty = await gate(redRun(''));
    expect(whyOf(empty.result)).toBe(UNREAD);
    const missing = await gate(redRun(undefined));
    expect(whyOf(missing.result)).toBe(UNREAD);
    const cut = await gate(redRun(CUT_OFF_TAIL));
    expect(cut.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(cut.result)).not.toBe('');
  });

  it('[GRC-07] a failure that the report lists after its first 50 details fails the gate and names its spec (valid)', async () => {
    const failures = [...Array.from({ length: 55 }, () => stub(RED_SPEC)), assertion(OUTSIDE_SPEC)];
    const log = taskOf('tools:test', failures, { details: 50 });
    const { result } = await gate(redRun(log));
    expect(whyOf(result)).toBe(OUTSIDE_WHY);
  });

  it('[GRC-08] a log that holds fewer failures than the summary counts is unread and fails the gate, also when every printed failure is in a RED file (invalid)', async () => {
    const log = taskOf('tools:test', [stub(RED_SPEC), stub(RED_SPEC)], { failedTests: 3 });
    const { result } = await gate(redRun(log));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(UNREAD_TASK);
  });

  it('[GRC-09] a failing spec with the same short path as a RED spec in another package is outside the RED files (exceptional)', async () => {
    const log = taskOf('cli:test', [stub(RED_SPEC)], { cwd: `${ROOT}/packages/cli` });
    const { result } = await gate(redRun(log));
    expect(whyOf(result)).toBe(
      'the group affected failed in specs that the RED commits did not change: packages/cli/scripts/test/bench-core-judge.spec.ts',
    );
  });

  it('[GRC-10] a report with unhandled errors fails the gate, though every printed failure is in a RED file (invalid)', async () => {
    const log = taskOf('tools:test', [stub(RED_SPEC)], { unhandled: true });
    const { result } = await gate(redRun(log));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe(UNREAD_TASK);
  });

  it('[GRC-11] a failed task that is no test fails the gate unless the lint, typecheck or build gate owns it in a red run (invalid)', async () => {
    const red = taskLog('tools:test', reportOf([stub(RED_SPEC)]));
    for (const task of ['schedule:api-report', 'tools:size', 'tools:dist-scan']) {
      const log = [red, taskLog(task, 'boom'), failedTasksFooter(['tools:test', task])].join('\n');
      const { result } = await gate(redRun(log));
      expect(whyOf(result)).toBe(`the group affected failed in tasks that are no test: ${task}`);
    }
    for (const task of ['tools:lint', 'tools:typecheck', 'tools:build']) {
      const log = [red, taskLog(task, 'boom'), failedTasksFooter(['tools:test', task])].join('\n');
      const { result } = await gate(redRun(log));
      expect(result.kind).toBe('pass');
    }
    const green = [red, taskLog('tools:lint', 'boom'), failedTasksFooter(['tools:lint'])].join(
      '\n',
    );
    const greenResult = await gate(greenRun(green));
    expect(greenResult.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRC-12] timeouts settle the group only when nothing else failed: an assertion, a failed non-test task and an unread task each keep it failed (invalid)', async () => {
    const slowSection = taskLog('tools:test', reportOf([timeout(OUTSIDE_SPEC)]));
    const slow = slowSection + failedTasksFooter(['tools:test']);
    const settled = await gate(greenRun(slow));
    expect(settled.result.kind).toBe('pass');
    const logs = [
      taskOf('tools:test', [timeout(OUTSIDE_SPEC), assertion('scripts/test/other.spec.ts')]),
      [
        slowSection,
        taskLog('tools:size', 'boom'),
        failedTasksFooter(['tools:test', 'tools:size']),
      ].join('\n'),
      slowSection + failedTasksFooter(['tools:test', 'cli:e2e']),
    ];
    for (const log of logs) {
      const { result } = await gate(greenRun(log));
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    }
  });

  it('[GRC-13] a task that the Nx summary marks failed with a full log is read from that log (valid)', async () => {
    const full = reportOf([stub(RED_SPEC), assertion(OUTSIDE_SPEC)]);
    const log = [
      '✖ nx run tools:test',
      '  full log: /full/tools-test.log',
      '',
      failedTasksFooter(['tools:test']),
    ].join('\n');
    const setup = redRun(log);
    const { result } = await gate({
      ...setup,
      files: { ...setup.files, '/full/tools-test.log': full },
    });
    expect(whyOf(result)).toBe(OUTSIDE_WHY);
  });

  it('[GRC-14] a rerun that exits 0 with no test file, or with no tests keeps the gate failed as a runner fault (invalid)', async () => {
    const log = taskOf('tools:test', [timeout(OUTSIDE_SPEC)]);
    const expected = {
      kind: 'failed',
      cause: `gate-tool-fault: preflight: the rerun of ${OUTSIDE_SPEC} printed no report that names it`,
    };
    const empty = await gate({
      ...greenRun(log),
      rules: [
        rerunRule([OUTSIDE_SPEC], 'empty'),
        { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
      ],
    });
    expect(empty.result).toStrictEqual(expected);
    const bare = await gate({
      ...greenRun(log),
      rules: [
        { match: ['node', RSTEST] },
        { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
      ],
    });
    expect(bare.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: preflight: printed no complete report for ${OUTSIDE_SPEC}`,
    });
  });

  it('[GRC-16] a changed spec in an affected log that holds the plain reporter and no md report is a fault of the runner, never a RED failure (exceptional)', async () => {
    const log =
      taskLog('tools:test', rstestFixture('plain-reporter-fail')) +
      failedTasksFooter(['tools:test']);
    const { result } = await gate({ ...redRun(log), git: { diff: 'tools/test/c.spec.ts\n' } });
    expect(result.kind).toBe('failed');
    expect(result.kind === 'failed' ? result.cause : '').toBe(
      'gate-tool-fault: preflight: the log of the group affected holds no rstest md report for tools/test/c.spec.ts; the gate environment must print it',
    );
  });

  it('[GRC-15] a rerun with a missing rstest binary of the main clone is a runner fault and no follow-up (exceptional)', async () => {
    const log = taskOf('tools:test', [timeout(OUTSIDE_SPEC)]);
    const { result, s } = await gate({ ...greenRun(log), absent: [RSTEST] });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: preflight: the main clone has no ${RSTEST}; install the main clone`,
    });
    expect(rerunsOf({ result, s })).toStrictEqual([]);
  });

  it('[GRC-16] a rerun whose report lists a failure keeps the spec failed and is a follow-up (invalid)', async () => {
    const log = taskOf('tools:test', [timeout(OUTSIDE_SPEC)]);
    const { result } = await gate(greenRun(log, 1));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GRC-17] a spec with no folder while the project graph cannot be read is a runner fault (exceptional)', async () => {
    const log =
      taskLog('tools:test', reportOf([timeout(OUTSIDE_SPEC)], { cwd: '/elsewhere' })) +
      failedTasksFooter(['tools:test']);
    const noGraph = await gate({ ...greenRun(log), missing: [GRAPH_FILE] });
    expect(noGraph.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: preflight: the project graph of the worktree cannot be read',
    });
  });
});
