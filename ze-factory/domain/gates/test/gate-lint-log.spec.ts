import { describe, expect, it } from '@rstest/core';
import {
  changedLintFailedIn,
  changedLintRanIn,
  changedLintTaskOf,
  failedTasksOf,
} from '../src/gate-parse.ts';

describe('changed-lint log reading: unit tests generated from this BDD description: Given the log of the repository group of the preflight, When the gate reads it after the group failed, Then a failed changed-lint task in the list of failed tasks, with or without colors, or a count with findings is a changed-lint failure (CLL-01), and a passed task, a count of 0, a diff with no file, another failed task, an empty log and a lookalike name are not (CLL-02 and CLL-03), and the passed line and the list of failed tasks are read as the notes say (CLL-04 to CLL-06)', () => {
  it('[CLL-01] a failed changed-lint task with colors, in the list of failed tasks, or a count with findings is a failure (valid)', () => {
    const logs = [
      '\u001b[31m✖\u001b[39m \u001b[2mnx run\u001b[22m tools:changed-lint\n  full log: /x',
      '✖ nx run tools:changed-lint',
      'Failed tasks:\n\n- tools:changed-lint\n',
      'changed-lint: 4 files, 3 findings',
      'changed-lint: 0 files\nchanged-lint: 2 files, 1 findings',
    ];
    expect(logs.map((log) => changedLintFailedIn(log))).toStrictEqual(logs.map(() => true));
  });

  it('[CLL-02] a passed task, a count of 0 findings and a diff with no file are no failure (invalid)', () => {
    const logs = [
      '✔ nx run tools:changed-lint',
      'changed-lint: 5 files, 0 findings',
      'changed-lint: 0 files',
      '✖ nx run tools:pr-size\n✔ nx run tools:changed-lint',
    ];
    expect(logs.map((log) => changedLintFailedIn(log))).toStrictEqual(logs.map(() => false));
  });

  it('[CLL-03] an empty log, another failed task and a task with a name that only starts like changed-lint are no failure (exceptional)', () => {
    const logs = ['', '- tools:docs-samples', '✖ nx run tools:changed-lint-other', 'changed-lint'];
    expect(logs.map((log) => changedLintFailedIn(log))).toStrictEqual(logs.map(() => false));
  });

  it('[CLL-04] a passed changed-lint line, with colors or a time, is a run; the failed tasks come with their full logs (valid)', () => {
    expect(changedLintRanIn('\u001b[32m✔\u001b[39m  nx run tools:changed-lint')).toBe(true);
    expect(changedLintRanIn('✔  nx run tools:changed-lint  [local cache]')).toBe(true);
    expect(changedLintRanIn('changed-lint: 3 files, 0 findings')).toBe(true);
    expect(failedTasksOf('✖ nx run tools:a\n  full log: /a.txt\n✖ nx run tools:b')).toStrictEqual([
      { name: 'tools:a', fullLog: '/a.txt' },
      { name: 'tools:b', fullLog: undefined },
    ]);
    expect(
      changedLintTaskOf([
        { name: 'tools:pr-size', fullLog: undefined },
        { name: 'tools:changed-lint', fullLog: '/l.txt' },
      ]),
    ).toStrictEqual({ name: 'tools:changed-lint', fullLog: '/l.txt' });
  });

  it('[CLL-05] a passed line of another task or a lookalike name is no run of changed-lint (invalid)', () => {
    expect(changedLintRanIn('✔  nx run tools:pr-size')).toBe(false);
    expect(changedLintRanIn('✔  nx run tools:changed-lint-other')).toBe(false);
    expect(changedLintRanIn('mention of changed-lint in text')).toBe(false);
    expect(
      changedLintTaskOf([{ name: 'tools:changed-lint-other', fullLog: undefined }]),
    ).toBeUndefined();
  });

  it('[CLL-06] an empty log has no failed task and no run, and a failed task listed twice counts once (exceptional)', () => {
    expect(changedLintRanIn('')).toBe(false);
    expect(failedTasksOf('')).toStrictEqual([]);
    expect(
      failedTasksOf(
        '✖ nx run tools:a\n  full log: /a.txt\nFailed tasks:\n\n- tools:a\n- tools:b\n',
      ),
    ).toStrictEqual([
      { name: 'tools:a', fullLog: '/a.txt' },
      { name: 'tools:b', fullLog: undefined },
    ]);
  });
});
