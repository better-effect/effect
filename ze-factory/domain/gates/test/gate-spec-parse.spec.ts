import { describe, expect, it } from '@rstest/core';
import { failureReportOf, isTestTask } from '../src/gate-spec-parse.ts';
import {
  CUT_OFF_TAIL,
  DEFAULT_REPORTER_FAILURE,
  E2E_SPEC,
  OUTSIDE_REPO,
  OUTSIDE_SPEC,
  PASSED_LINES,
  PLACE,
  RED_REPO,
  RED_SPEC,
  ROOT,
  assertion,
  failedTasksFooter,
  reportOf,
  stub,
  taskLog,
  timeout,
} from './support/gate-logs.ts';

const TOOLS = `${ROOT}/tools`;

function pathsOf(log: string): readonly (string | undefined)[] {
  return failureReportOf(log, PLACE).specs.map((spec) => spec.repoPath);
}

describe('failure report of the group affected: unit tests generated from this BDD description: Given the log of the group affected after it failed, When the gate reads it, Then it names each failing spec with its exact path in the repository, as the rstest report, its failure list beyond the first 50, the default reporter and a full log file print it (GSP-01 to GSP-04, GSP-10), names a timeout only by the message of its own failure (GSP-02), marks as unread each failed test task whose log it cannot read to the end, also with unhandled errors, a count that does not agree, a missing section and a test task that did not run (GSP-05 to GSP-07), keeps two specs with one short path in two packages apart (GSP-08), and reads an empty, cut-off, colored or very long log without a throw (GSP-09)', () => {
  it('[GSP-01] reads the specs of an rstest report with the folder of the report and the exact path in the repository, and marks the spec that only timed out (valid)', () => {
    const log = [
      taskLog('tools:test-pr-process', reportOf([stub(), timeout()])),
      failedTasksFooter(['tools:test-pr-process']),
    ].join('\n');
    expect(failureReportOf(log, PLACE)).toStrictEqual({
      specs: [
        {
          path: RED_SPEC,
          repoPath: RED_REPO,
          folder: TOOLS,
          task: 'tools:test-pr-process',
          onlyTimeouts: false,
          cases: [
            {
              title: '[BB-01] passes a ratio',
              types: ['Error'],
              messages: ['not implemented (RED placeholder)'],
              files: [RED_SPEC],
            },
          ],
        },
        {
          path: OUTSIDE_SPEC,
          repoPath: OUTSIDE_REPO,
          folder: TOOLS,
          task: 'tools:test-pr-process',
          onlyTimeouts: true,
          cases: [
            {
              title: '[RSG-01] the case (valid)',
              types: ['Error'],
              messages: ['test timed out in 60000ms (no expect assertions completed)'],
              files: [OUTSIDE_SPEC],
            },
          ],
        },
      ],
      unread: [],
      otherTasks: [],
      notRun: [],
    });
  });

  it('[GSP-02] a timeout is the message of the failure itself: a title with ETIMEDOUT is no timeout, a message that ends with ETIMEDOUT is one, and a spec with one timeout and one assertion failure is no timeout (valid)', () => {
    const lint = {
      spec: 'test/lint.spec.ts',
      title: '[L-1] runs the linter',
      message: 'spawnSync node ETIMEDOUT',
    };
    const log = [
      taskLog(
        'tools:test',
        reportOf([
          assertion('test/net.spec.ts', '[N-1] maps ETIMEDOUT to a retry'),
          lint,
          timeout('test/mixed.spec.ts', '[M-1] slow'),
          assertion('test/mixed.spec.ts', '[M-2] wrong'),
        ]),
      ),
      failedTasksFooter(['tools:test']),
    ].join('\n');
    const flags = failureReportOf(log, PLACE).specs.map((spec) => [spec.path, spec.onlyTimeouts]);
    expect(flags).toStrictEqual([
      ['test/net.spec.ts', false],
      ['test/lint.spec.ts', true],
      ['test/mixed.spec.ts', false],
    ]);
  });

  it('[GSP-03] reads the FAIL line and the file mark of the default reporter, with colors, and reads no failure from words in a title, a message or a line of text (valid)', () => {
    const colored = `\u001b[31m${DEFAULT_REPORTER_FAILURE}\u001b[39m`;
    expect(pathsOf(taskLog('cache:test', colored))).toStrictEqual([
      'packages/cache/test/pick-categories.spec.ts',
    ]);
    const title = stub(
      'scripts/test/new-thing.spec.ts',
      '[NT-1] a failed other.spec.ts is reported',
    );
    const message = {
      ...stub('scripts/test/new-thing.spec.ts', '[NT-2] x'),
      message: 'expected \\"FAIL  test/pick.spec.ts\\" to be x',
    };
    const log = taskLog('tools:test', reportOf([title, message]));
    expect(pathsOf(log)).toStrictEqual(['tools/scripts/test/new-thing.spec.ts']);
    const prose = taskLog(
      'tools:test',
      'a failed run of other.spec.ts and x.spec.ts failed to start\nsee FAIL in docs',
    );
    expect(failureReportOf(prose, PLACE).specs).toStrictEqual([]);
  });

  it('[GSP-04] reads the failure list beyond the first 50 details, so the 56th failure of another spec is a failing spec, and the report is complete when the counts agree (valid)', () => {
    const many = Array.from({ length: 55 }, (_, at) =>
      stub('scripts/test/new-thing.spec.ts', `[NT-${String(at + 1)}] case`),
    );
    const failures = [
      ...many,
      assertion('scripts/test/zz-outside.spec.ts', '[ZZ-01] real regression'),
    ];
    const log =
      taskLog('tools:test-x', reportOf(failures, { details: 50 })) +
      failedTasksFooter(['tools:test-x']);
    expect(failureReportOf(log, PLACE)).toMatchObject({
      specs: [
        { repoPath: 'tools/scripts/test/new-thing.spec.ts' },
        { repoPath: 'tools/scripts/test/zz-outside.spec.ts' },
      ],
      unread: [],
    });
  });

  it('[GSP-05] marks a task as unread when the failures that the report counts are not all in the log, or when a file failed and no failure is listed (invalid)', () => {
    const three = [stub(), stub(RED_SPEC, '[BB-02] b'), stub(RED_SPEC, '[BB-03] c')];
    const short =
      taskLog('tools:test-a', reportOf(three, { failedTests: 5 })) +
      failedTasksFooter(['tools:test-a']);
    expect(failureReportOf(short, PLACE).unread).toStrictEqual(['tools:test-a']);
    const noList =
      taskLog('tools:test-a', reportOf([], { failedFiles: 2, failedTests: 0 })) +
      failedTasksFooter(['tools:test-a']);
    expect(failureReportOf(noList, PLACE).unread).toStrictEqual(['tools:test-a']);
    const cutList =
      taskLog(
        'tools:test-a',
        reportOf(three, { failedTests: 80 }).replaceAll(/### \[F0[23]\][\s\S]*?```\n\n/gu, ''),
      ) + failedTasksFooter(['tools:test-a']);
    expect(failureReportOf(cutList, PLACE).unread).toStrictEqual(['tools:test-a']);
  });

  it('[GSP-06] marks a task as unread when the report holds unhandled errors, which carry no path, also beside a RED failure and beside a timeout (invalid)', () => {
    const log =
      taskLog('tools:test', reportOf([stub()], { unhandled: true })) +
      failedTasksFooter(['tools:test']);
    expect(failureReportOf(log, PLACE)).toMatchObject({ unread: ['tools:test'] });
    const slow =
      taskLog('tools:test', reportOf([timeout()], { unhandled: true })) +
      failedTasksFooter(['tools:test']);
    expect(failureReportOf(slow, PLACE).unread).toStrictEqual(['tools:test']);
  });

  it('[GSP-07] marks a failed test task that has no section of its own, a section that names no spec, a configuration task such as e2e:ci and a test task that did not run (invalid)', () => {
    expect(failureReportOf(CUT_OFF_TAIL, PLACE)).toMatchObject({
      unread: ['the log', 'cli:test', 'cli:e2e'],
      specs: [{ path: E2E_SPEC, repoPath: undefined }],
    });
    const log = [
      taskLog('tools:test-pr-process', 'error: No such remote origin'),
      PASSED_LINES,
      taskLog('cli:e2e:ci', 'boom'),
      failedTasksFooter(['tools:test-pr-process', 'cli:e2e:ci'], ['tools:test-real', 'tools:test']),
    ].join('\n');
    expect(failureReportOf(log, PLACE).unread).toStrictEqual([
      'tools:test-pr-process',
      'cli:e2e:ci',
      'tools:test-real (not run)',
    ]);
  });

  it('[GSP-08] two specs with one short path in two packages stay apart by the folder of their report or by the root of their project, and a path that leaves the worktree or has no known folder has no path in the repository (valid)', () => {
    const cache = taskLog(
      'cache:test',
      reportOf([stub('test/options-read-once.spec.ts', '[C-1] red')], {
        cwd: `${ROOT}/packages/cache`,
      }),
    );
    const kernel = taskLog(
      'kernel:test',
      reportOf([assertion('test/options-read-once.spec.ts', '[K-1] x')], {
        cwd: `${ROOT}/packages/kernel`,
      }),
    );
    expect(pathsOf(`${cache}\n${kernel}`)).toStrictEqual([
      'packages/cache/test/options-read-once.spec.ts',
      'packages/kernel/test/options-read-once.spec.ts',
    ]);
    const byRoot = taskLog('kernel:test', ' FAIL  test/options-read-once.spec.ts > [K-1] x');
    expect(pathsOf(byRoot)).toStrictEqual(['packages/kernel/test/options-read-once.spec.ts']);
    expect(pathsOf(' FAIL  test/options-read-once.spec.ts > [K-1] x')).toStrictEqual([undefined]);
    expect(pathsOf(taskLog('unknown:test', ' FAIL  test/a.spec.ts > t'))).toStrictEqual([
      undefined,
    ]);
    expect(
      pathsOf(taskLog('kernel:test', ' FAIL  ../../../elsewhere/a.spec.ts > t')),
    ).toStrictEqual([undefined]);
    expect(
      pathsOf(taskLog('kernel:test', ` FAIL  ${ROOT}/packages/kernel/test/a.spec.ts > t`)),
    ).toStrictEqual(['packages/kernel/test/a.spec.ts']);
  });

  it('[GSP-09] reads an empty log as no failure, a path with a space, a hyperlink around a path, and a line of 200000 characters in less than half a second (exceptional)', () => {
    expect(failureReportOf('', PLACE)).toStrictEqual({
      specs: [],
      unread: [],
      otherTasks: [],
      notRun: [],
    });
    const spaced = taskLog('tools:test', reportOf([assertion('test/my thing.spec.ts')]));
    expect(failureReportOf(spaced, PLACE).specs.map((spec) => spec.path)).toStrictEqual([
      'test/my thing.spec.ts',
    ]);
    const link = ` FAIL  \u001b]8;;file:///x/test/a.spec.ts\u0007test/a.spec.ts\u001b]8;;\u0007 > t`;
    expect(
      failureReportOf(taskLog('tools:test', link), PLACE).specs.map((spec) => spec.path),
    ).toStrictEqual(['test/a.spec.ts']);
    const started = performance.now();
    const long = taskLog(
      'tools:test',
      `failed ${'a'.repeat(200_000)}\n${'x.spec.ts '.repeat(20_000)}`,
    );
    failureReportOf(long, PLACE);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('[GSP-10] reads the section of a task from the full log file that the summary names, and marks the task as unread when the file is not given (valid, invalid)', () => {
    const summary = '✖ nx run tools:test-frozen-gates\n  full log: /x/y\n';
    const withFile = {
      ...PLACE,
      fullLogs: new Map([['tools:test-frozen-gates', reportOf([stub()])]]),
    };
    expect(failureReportOf(summary, withFile)).toMatchObject({
      specs: [{ repoPath: RED_REPO }],
      unread: [],
    });
    expect(failureReportOf(summary, PLACE)).toMatchObject({
      specs: [],
      unread: ['tools:test-frozen-gates'],
    });
  });

  it('[GSP-11] lists the failed tasks that are no test task, and knows the test targets (valid)', () => {
    const log = failedTasksFooter(['schedule:api-report', 'cli:lint', 'tools:test-docs']);
    expect(failureReportOf(log, PLACE).otherTasks).toStrictEqual([
      'schedule:api-report',
      'cli:lint',
    ]);
    const targets = [
      'cli:test',
      'tools:test-docs',
      'cli:e2e',
      'cli:e2e:ci',
      'cli:lint',
      'core:contest',
      'tools',
    ];
    expect(targets.map(isTestTask)).toStrictEqual([true, true, true, true, false, false, false]);
  });

  it('[GSP-12] reads the message of a failure that stands on one line with its braces, and keeps a message with a quote (valid, exceptional)', () => {
    const inline = [
      '# Rstest Test Execution Report',
      '## Summary',
      '```json',
      '{"counts":{"failedFiles":1,"failedTests":2}}',
      '```',
      `### [F01] ${OUTSIDE_SPEC} :: [A-01] c`,
      '    { "message": "test timed out in 60000ms" }',
      `### [F02] ${OUTSIDE_SPEC} :: [A-02] d`,
      '    { "message": "expected \\"x\\" to be y" }',
    ].join('\n');
    expect(failureReportOf(taskLog('tools:test', inline), PLACE).specs).toMatchObject([
      { repoPath: OUTSIDE_REPO, onlyTimeouts: false },
    ]);
    const only = inline
      .split('\n')
      .slice(0, 7)
      .join('\n')
      .replace('failedTests":2', 'failedTests":1');
    expect(failureReportOf(taskLog('tools:test', only), PLACE).specs).toMatchObject([
      { repoPath: OUTSIDE_REPO, onlyTimeouts: true },
    ]);
  });
});
