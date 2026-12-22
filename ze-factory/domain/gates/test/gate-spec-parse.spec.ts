import { describe, expect, it } from '@rstest/core';
import { failureReportOf, isTestTask } from '../src/gate-spec-parse.ts';
import {
  CUT_OFF_TAIL,
  DEFAULT_REPORTER_FAILURE,
  E2E_SPEC,
  OUTSIDE_SPEC,
  PASSED_LINES,
  RED_SPEC,
  WORKER_SPEC,
  WORKER_TIMEOUT_TAIL,
  failedTasksFooter,
  reportOf,
  stubFailure,
  taskLog,
  timeoutFailure,
} from './support/gate-logs.ts';

describe('failure report of the group affected: unit tests generated from this BDD description: Given the log of the group affected after it failed, When the gate reads it, Then it names each failing spec as the rstest report, the default reporter and a cut-off tail print it (GSP-01, GSP-03, GSP-07), names the specs that timed out (GSP-02, GSP-04), names each failed test task that prints no spec (GSP-05, GSP-06), leaves a failed task that is no test task out (GSP-08), and reads an empty or cut-off log without a throw (GSP-07)', () => {
  it('[GSP-01] reads every spec of an rstest report from its headings, in the order of the report and with no duplicate (valid)', () => {
    const log = reportOf([
      stubFailure(RED_SPEC, 1),
      stubFailure(RED_SPEC, 2),
      timeoutFailure(OUTSIDE_SPEC, 3),
    ]);
    expect(failureReportOf(log)).toStrictEqual({
      specs: [RED_SPEC, OUTSIDE_SPEC],
      timedOut: [OUTSIDE_SPEC],
      unnamedTasks: [],
    });
  });

  it('[GSP-02] reads a timeout from the message of the failure block and gives it to the spec of that block only (valid)', () => {
    const log = reportOf([timeoutFailure(OUTSIDE_SPEC, 1), stubFailure(RED_SPEC, 2)]);
    expect(failureReportOf(log).timedOut).toStrictEqual([OUTSIDE_SPEC]);
  });

  it('[GSP-03] reads the specs of the default reporter from its FAIL line and its file mark, with colors (valid)', () => {
    const colored = `\u001b[31m${DEFAULT_REPORTER_FAILURE}\u001b[39m`;
    expect(failureReportOf(colored).specs).toStrictEqual(['test/pick-categories.spec.ts']);
  });

  it('[GSP-04] reads a worker that did not start from the line itself, with the failed task named as the footer prints it (valid)', () => {
    expect(failureReportOf(WORKER_TIMEOUT_TAIL)).toStrictEqual({
      specs: [WORKER_SPEC],
      timedOut: [WORKER_SPEC],
      unnamedTasks: [],
    });
  });

  it('[GSP-05] names a failed test task whose own output prints no spec, and not a task that prints one (invalid)', () => {
    const log = [
      taskLog('tools:test-pr-process', 'error: No such remote origin'),
      PASSED_LINES,
      taskLog('tools-worker-report:test', stubFailure(WORKER_SPEC)),
      failedTasksFooter(['tools:test-pr-process', 'tools-worker-report:test']),
    ].join('\n');
    expect(failureReportOf(log)).toStrictEqual({
      specs: [WORKER_SPEC],
      timedOut: [],
      unnamedTasks: ['tools:test-pr-process'],
    });
  });

  it('[GSP-06] names every failed test task when the whole log prints no spec (invalid)', () => {
    const log = ['boom', failedTasksFooter(['cli:test', 'cli:e2e', 'core:test-docs'])].join('\n');
    expect(failureReportOf(log)).toStrictEqual({
      specs: [],
      timedOut: [],
      unnamedTasks: ['cli:test', 'cli:e2e', 'core:test-docs'],
    });
  });

  it('[GSP-07] reads an empty log as no failure and a cut-off tail by the spec of its candidate file, with no unnamed task (exceptional)', () => {
    expect(failureReportOf('')).toStrictEqual({ specs: [], timedOut: [], unnamedTasks: [] });
    expect(failureReportOf(CUT_OFF_TAIL)).toStrictEqual({
      specs: [E2E_SPEC],
      timedOut: [],
      unnamedTasks: [],
    });
    expect(failureReportOf('}\n```\n\nWarning: command "rstest run" exited')).toStrictEqual({
      specs: [],
      timedOut: [],
      unnamedTasks: [],
    });
  });

  it('[GSP-08] leaves a failed task of another target out, and knows which targets are test tasks (invalid)', () => {
    const log = failedTasksFooter(['cli:lint', 'core:typecheck', 'cli:build']);
    expect(failureReportOf(log).unnamedTasks).toStrictEqual([]);
    expect(
      ['cli:test', 'tools:test-docs', 'cli:e2e', 'cli:lint', 'core:contest', 'tools'].map(
        isTestTask,
      ),
    ).toStrictEqual([true, true, true, false, false, false]);
  });
});
