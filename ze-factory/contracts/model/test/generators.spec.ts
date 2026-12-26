import { describe, expect, it } from '@rstest/core';
import { generatorRunsForTasks, generatorRunsOf } from '../src/index.ts';

const REPORT = {
  when: '^packages/([a-z-]+)/src/',
  writes: 'packages/$1/etc/$1.api.md',
  command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
};
const LINT = { when: '^tools/config/lint/', writes: '.oxlintrc.json', command: ['pnpm', 'gen'] };

describe('generators of the config: unit tests generated from this BDD description: Given the generators of the config and the changed files, When a file matches a pattern, Then its command and its output file get the groups of the match (GEN-01), two files of one package give one run (GEN-02), no match gives no run (GEN-03), and a group that does not exist becomes empty text (GEN-04), and a failed task gives the run of the generator that repairs it only (GEN-05)', () => {
  it('[GEN-01] a changed source file names the report of its package, in the order of the config (valid)', () => {
    expect(
      generatorRunsOf([REPORT, LINT], ['tools/config/lint/a.ts', 'packages/kernel/src/scope.ts']),
    ).toStrictEqual([
      {
        writes: 'packages/kernel/etc/kernel.api.md',
        command: ['pnpm', 'nx', 'run', 'kernel:api-report-write'],
      },
      { writes: '.oxlintrc.json', command: ['pnpm', 'gen'] },
    ]);
  });

  it('[GEN-02] two files of one package give one run, and two packages give two (valid)', () => {
    const files = ['packages/core/src/a.ts', 'packages/core/src/b.ts', 'packages/cli/src/c.ts'];
    expect(generatorRunsOf([REPORT], files).map((run) => run.writes)).toStrictEqual([
      'packages/core/etc/core.api.md',
      'packages/cli/etc/cli.api.md',
    ]);
  });

  it('[GEN-03] a file outside the patterns, no file and no generator give no run (invalid)', () => {
    expect(generatorRunsOf([REPORT, LINT], ['packages/core/test/a.spec.ts'])).toStrictEqual([]);
    expect(generatorRunsOf([REPORT], [])).toStrictEqual([]);
    expect(generatorRunsOf([], ['packages/core/src/a.ts'])).toStrictEqual([]);
  });

  it('[GEN-04] a group that the pattern does not have becomes empty text (exceptional)', () => {
    const odd = { when: '^a', writes: 'x$2', command: ['run', '$1'] };
    expect(generatorRunsOf([odd], ['a.ts'])).toStrictEqual([{ writes: 'x', command: ['run', ''] }]);
  });

  it('[GEN-05] a failed task gives the run of the generator that repairs it, and a generator with no repairs, another task and a path give none (valid, invalid)', () => {
    const repairing = { ...REPORT, repairs: '^([a-z][a-z-]*):api-report$' };
    const tasks = ['cli:api-report', 'kernel:build', 'packages/core/src/a.ts', '../x:api-report'];
    expect(generatorRunsForTasks([repairing, LINT], tasks)).toStrictEqual([
      {
        writes: 'packages/cli/etc/cli.api.md',
        command: ['pnpm', 'nx', 'run', 'cli:api-report-write'],
      },
    ]);
    expect(generatorRunsForTasks([REPORT, LINT], tasks)).toStrictEqual([]);
  });

  it('[GEN-06] a command with two outputs gives one run, and each output gets the groups of the match (valid)', () => {
    const guide = {
      when: '^docs/([a-z]+)/',
      writes: ['out/$1.md', 'out/$1/'],
      command: ['pnpm', 'gen', '$1'],
    };
    expect(generatorRunsOf([guide], ['docs/a/one.md', 'docs/a/two.md'])).toStrictEqual([
      { writes: ['out/a.md', 'out/a/'], command: ['pnpm', 'gen', 'a'] },
    ]);
  });
});
