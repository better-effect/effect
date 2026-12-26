import { afterEach, describe, expect, it } from '@rstest/core';
import { prIdentity } from '@better-effect/tools-changed-files/pr-identity';
import type { PrSizeEnvironment } from '../src/pr-size.ts';
import { FAILURE, GUIDE, WARNING, added, removeTempDirs, run } from './support/pr-size.ts';
import type { Outcome } from './support/pr-size.ts';

afterEach(removeTempDirs);

describe('[pr-size] annotations and identity', () => {
  for (const [name, count, prefix, text] of [
    ['a warning', 1001, '::warning::', WARNING],
    ['a failure', 2001, '::error::', FAILURE],
  ] as const) {
    it(`[PS-10] in GitHub Actions ${name} is also an annotation`, () => {
      const repo = added(count);
      const annotated = (outcome: Outcome): readonly string[] =>
        outcome.stdout.split('\n').filter((line) => line.startsWith(prefix) && line.includes(text));

      expect(annotated(run(repo, { GITHUB_ACTIONS: 'true' }))).toHaveLength(1);
      const local = run(repo);
      expect(local.stdout).toContain(text);
      expect(local.stdout).not.toContain('::');
    });
  }
});

describe('[pr-size] pull request identity', () => {
  const queueRef = (base: string, sha: string): string =>
    `refs/heads/gh-readonly-queue/${base}/pr-938-${sha}`;

  const identified: readonly (readonly [string, PrSizeEnvironment, boolean])[] = [
    ['the pull request number', { PR_NUMBER: '938' }, false],
    ['a queue ref', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) }, true],
    ['a slashed base', { PR_SIZE_QUEUE_REF: queueRef('release/1', 'b'.repeat(64)) }, true],
  ];

  for (const [name, env, queue] of identified) {
    it(`[PS-19] [regression] ${name} gives the identity`, () => {
      expect(prIdentity(env)).toEqual({ pr: 938, queue, note: undefined });
    });
  }

  const badNumber = 'PR_NUMBER is not a pull request number';
  const badRef = 'PR_SIZE_QUEUE_REF is not a merge queue ref';

  const unidentified: readonly (readonly [string, PrSizeEnvironment, boolean, string])[] = [
    ['a leading zero', { PR_NUMBER: '0938' }, false, badNumber],
    ['a negative number', { PR_NUMBER: '-1' }, false, badNumber],
    ['a word', { PR_NUMBER: 'abc' }, false, badNumber],
    ['a short queue sha', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(39)) }, true, badRef],
    ['an issue branch', { PR_SIZE_QUEUE_REF: 'refs/heads/issue-938' }, true, badRef],
    [
      'both variables',
      { PR_NUMBER: '938', PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) },
      true,
      'both PR_NUMBER and PR_SIZE_QUEUE_REF are set',
    ],
    ['neither variable', {}, false, 'neither PR_NUMBER nor PR_SIZE_QUEUE_REF is set'],
  ];

  for (const [name, env, queue, note] of unidentified) {
    it(`[PS-19] [regression] ${name} gives no identity and says why`, () => {
      expect(prIdentity(env)).toStrictEqual({ pr: undefined, queue, note });
    });
  }
});

describe('[pr-size] command arguments', () => {
  it('[PS-45] the command without exactly one --guide path prints the usage line and exits 2', () => {
    const repo = added(1);
    const wrong: readonly (readonly string[])[] = [
      [],
      ['--guide'],
      ['--guide', ''],
      [`--guide=${GUIDE}`],
      ['--other', GUIDE],
      ['--guide', GUIDE, 'extra'],
    ];

    const outcomes = wrong.map((args) => {
      const { status, output } = run(repo, {}, args);
      return { args, status, output };
    });

    expect(outcomes).toStrictEqual(
      wrong.map((args) => ({
        args,
        status: 2,
        output: 'pr-size: usage: pr-size --guide <path>\n',
      })),
    );
  });
});
