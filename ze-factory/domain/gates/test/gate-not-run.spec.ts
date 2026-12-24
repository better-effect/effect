import { describe, expect, it } from '@rstest/core';
import type { ExecRule } from '@better-effect/zf-testkit';
import { GOOD_PREFLIGHT, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  GRAPH,
  GRAPH_FILE,
  OUTSIDE_SPEC,
  assertion,
  failedTasksFooter,
  reportOf,
  rerunRule,
  taskLog,
} from './support/gate-logs.ts';
import { batchesOf, commandOf } from '../src/gate-not-run.ts';
import { failureReportOf } from '../src/gate-spec-parse.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const PLACE = { root: '/tree', projectRoots: new Map<string, string>(), fullLogs: new Map() };
const NOT_RUN = ['cli:test', 'core:test', 'cli:lint', 'core:typecheck'];

function bailedGreen(more: readonly ExecRule[] = []): Setup {
  const log =
    taskLog('tools:test', reportOf([assertion(OUTSIDE_SPEC)])) +
    failedTasksFooter(['tools:test'], NOT_RUN);
  return {
    input: { state: 'green' },
    rules: [
      ...more,
      rerunRule([OUTSIDE_SPEC], 'pass'),
      { match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } },
    ],
    files: { [GRAPH_FILE]: GRAPH, [AFFECTED_FILE]: log },
  };
}

function runManyCalls(made: Awaited<ReturnType<typeof gate>>) {
  return made.s.exec.calls.filter((call) => call.logFile?.includes('affected-not-run') === true);
}

function runManyOf(made: Awaited<ReturnType<typeof gate>>): readonly (readonly string[])[] {
  return runManyCalls(made).map((call) => call.args);
}

describe('the tasks that a stopped affected group did not run: unit tests generated from this BDD description: Given a GREEN log of the group affected that stopped at a failed spec and lists tasks it did not run, When the failed spec passes alone, Then the gate runs the not-run tasks one target at a time and passes only when they pass (GNR-01), a not-run task that fails is a follow-up (GNR-02), a not-run task that cannot run is a fault of the runner (GNR-03), a log with no not-run task runs nothing (GNR-04), and the report keeps every not-run task name and drops a task that failed, and the batches group the names by target and configuration (GNR-05 to GNR-07)', () => {
  it('[GNR-01] a flaky outside spec that passes alone does not pass the gate before the tasks that the stop skipped have run, test and non-test ones (valid)', async () => {
    const made = await gate(bailedGreen());
    expect(made.result.kind).toBe('pass');
    expect(runManyOf(made)).toStrictEqual([
      ['nx', 'run-many', '-t', 'test', '-p', 'cli,core'],
      ['nx', 'run-many', '-t', 'lint', '-p', 'cli'],
      ['nx', 'run-many', '-t', 'typecheck', '-p', 'core'],
    ]);
    expect(runManyCalls(made).every((call) => call.heavy === true && call.follows === true)).toBe(
      true,
    );
  });

  it('[GNR-02] a skipped task that fails when it runs is a follow-up for the model and names the failed task, and the later batches do not run (invalid)', async () => {
    const stdout = ' NX   Running target test failed\n\nFailed tasks:\n\n- cli:test\n';
    const made = await gate(
      bailedGreen([
        { match: ['pnpm', 'nx', 'run-many', '-t', 'test'], output: { code: 1, stdout } },
      ]),
    );
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(made.result)).toBe(
      'the group affected stopped at a failed task and left tasks that were not run; they failed when they ran: cli:test',
    );
    expect(runManyOf(made)).toHaveLength(1);
  });

  it('[GNR-03] a skipped task whose run times out or exits with no named task is a runner fault or names the exit code (exceptional)', async () => {
    const timeout = await gate(
      bailedGreen([{ match: ['pnpm', 'nx', 'run-many', '-t', 'test'], error: 'timeout' }]),
    );
    expect(timeout.result).toMatchObject({ kind: 'failed' });
    expect(JSON.stringify(timeout.result)).toContain('gate-tool-fault: preflight');
    const silent = await gate(
      bailedGreen([
        { match: ['pnpm', 'nx', 'run-many', '-t', 'test'], output: { code: 2, stdout: 'boom' } },
      ]),
    );
    expect(whyOf(silent.result)).toContain('test exited with 2');
  });

  it('[GNR-04] a group log that lists no skipped task runs no extra task (valid)', async () => {
    const setup = bailedGreen();
    const log =
      taskLog('tools:test', reportOf([assertion(OUTSIDE_SPEC)])) +
      failedTasksFooter(['tools:test']);
    const made = await gate({ ...setup, files: { [GRAPH_FILE]: GRAPH, [AFFECTED_FILE]: log } });
    expect(made.result.kind).toBe('pass');
    expect(runManyOf(made)).toStrictEqual([]);
  });

  it('[GNR-05] the report keeps every skipped task name and drops a name that also failed (valid, invalid)', () => {
    const log =
      taskLog('tools:test', reportOf([assertion(OUTSIDE_SPEC)])) +
      failedTasksFooter(['tools:test'], [...NOT_RUN, 'tools:test']);
    expect(failureReportOf(log, PLACE).notRun).toStrictEqual(NOT_RUN);
    expect(failureReportOf('', PLACE).notRun).toStrictEqual([]);
  });

  it('[GNR-06] the batches group the names by target and configuration, keep each project once and drop a name with no target (valid, invalid)', () => {
    expect(
      batchesOf(['a:test', 'b:test', 'a:test', 'a:e2e:ci', 'b:e2e:ci', 'c:', 'lonely']),
    ).toStrictEqual([
      { target: 'test', configuration: undefined, projects: ['a', 'b'] },
      { target: 'e2e', configuration: 'ci', projects: ['a', 'b'] },
    ]);
    expect(batchesOf([])).toStrictEqual([]);
  });

  it('[GNR-07] the command of a batch is an argument array with the target, the configuration and the projects (valid)', () => {
    expect(
      commandOf({ target: 'test', configuration: undefined, projects: ['a', 'b'] }),
    ).toStrictEqual(['pnpm', 'nx', 'run-many', '-t', 'test', '-p', 'a,b']);
    expect(commandOf({ target: 'e2e', configuration: 'ci', projects: ['a'] })).toStrictEqual([
      'pnpm',
      'nx',
      'run-many',
      '-t',
      'e2e',
      '-c',
      'ci',
      '-p',
      'a',
    ]);
  });
});
