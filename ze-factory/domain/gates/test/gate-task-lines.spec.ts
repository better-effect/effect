import { describe, expect, it } from '@rstest/core';
import { taskLinesOf, taskTextOf } from '../src/gate-task-lines.ts';

const LOG = [
  '> nx run kernel:lint',
  'lint line',
  '> nx run kernel:api-report',
  '',
  '> node packages/tools/api-report/src/main.ts kernel',
  'warning: a.d.ts:2: ae-undocumented Missing documentation for "A".',
  'run-main.d.ts:3: ae-undocumented Missing documentation for "MainSignal".',
  `run-main.d.ts:4: ${'x'.repeat(300)}`,
  'Warning: command "node api-report.ts" exited with non-zero status code',
  '✔  nx run kernel:test',
  'later line',
].join('\n');

describe('lines of a failed task: unit tests generated from this BDD description: Given the log of the group affected, When a task that is no test failed, Then the follow-up names the first lines of the output of that task that are no warning and no command line, cut to a fixed count and width, and a task with no part in the log or with only warnings is named alone', () => {
  it('[GTL-01] the lines of the task are kept without warnings, command lines and the parts of other tasks, and a long line is cut (valid)', () => {
    const lines = taskLinesOf(LOG, 'kernel:api-report');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      'run-main.d.ts:3: ae-undocumented Missing documentation for "MainSignal".',
    );
    expect(lines[1]).toHaveLength(200);
    expect(taskTextOf(LOG, 'kernel:api-report')).toContain('kernel:api-report (the first lines');
  });

  it('[GTL-02] at most 8 lines are kept, also when the part has no end line (valid, exceptional)', () => {
    const many = [
      '> nx run a:size',
      ...Array.from({ length: 30 }, (_, at) => `line ${String(at)}`),
    ];
    expect(taskLinesOf(many.join('\r\n'), 'a:size')).toHaveLength(8);
  });

  it('[GTL-03] a task with no part in the log, a part with only warnings and an empty log give the task name alone (invalid, exceptional)', () => {
    expect(taskTextOf(LOG, 'wire:size')).toBe('wire:size');
    expect(taskTextOf('> nx run a:b\nwarning: only\n> nx run c:d', 'a:b')).toBe('a:b');
    expect(taskTextOf('', 'a:b')).toBe('a:b');
    expect(taskLinesOf(LOG, 'kernel:api')).toStrictEqual([]);
  });
});
