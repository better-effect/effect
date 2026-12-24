import { describe, expect, it } from '@rstest/core';
import { markedComments, pullRows, stageRows } from '../src/index.ts';
import type { BoardComment, CheckState, IssueFacts, PullFacts, PullRow } from '../src/index.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const UPDATED = '2026-12-21T18:48:00Z';

function pull(overrides: Partial<PullFacts> = {}): PullFacts {
  return {
    number: 3610,
    title: 'chore(sync): the sync pack',
    url: 'https://github.com/better-effect/effect/pull/3610',
    author: 'valorkin',
    draft: false,
    labels: [],
    headSHA: '7bf2a9e2c588324a513bdacaaf0ddf9e795308e4',
    updatedAt: UPDATED,
    body: 'Closes #3024',
    closing: [],
    checks: [],
    verdict: undefined,
    ...overrides,
  };
}

function issue(number: number, labels: readonly string[]): IssueFacts {
  return { number, title: `title of #${String(number)}`, labels };
}

function rowsOf(
  pulls: readonly PullFacts[],
  issues: readonly IssueFacts[] = [],
  comments: readonly BoardComment[] = [],
): readonly PullRow[] {
  return pullRows(pulls, issues, markedComments(comments), NOW);
}

function rowFor(rows: readonly PullRow[], number: number): PullRow | undefined {
  return rows.find((row) => row.number === number);
}

function comment(id: number, issueNumber: number, body: string, createdAt: string): BoardComment {
  return {
    id,
    issue: issueNumber,
    author: 'valorkin',
    createdAt,
    updatedAt: createdAt,
    url: `https://github.com/better-effect/effect/issues/${String(issueNumber)}#issuecomment-${String(id)}`,
    body,
  };
}

function claim(id: number, issueNumber: number, leaseUntil: string): BoardComment {
  return {
    ...comment(
      id,
      issueNumber,
      `CLAIM stage=green worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=${leaseUntil} step=in-green head=none run=valorkin/mac/hd-worker-1@20261221T173253Z`,
      '2026-12-21T17:32:53Z',
    ),
    updatedAt: '2026-12-21T18:40:00Z',
  };
}

function checksOf(state: CheckState, count: number): PullFacts['checks'] {
  return Array.from({ length: count }, (_, index) => ({ name: `job-${String(index)}`, state }));
}

const GREEN_ISSUE: IssueFacts = {
  number: 3024,
  title: 'chore(sync): the sync pack',
  labels: ['stage:green'],
};

describe('factory board pull rows: unit tests generated from this BDD description: Given open pull requests with labels, closing issues, a Closes line, checks and a review verdict, the markers of the issues and an input clock, When the pull rows are built, Then each row shows the stage of the issue that the PR closes and whether the PR label is ok, missing or differs (FBM-10); an issue found from the Closes line, no issue and no stage give "no issue" and "no stage" (FBM-11); the checks text is "<n> failed", "<n> run", "<passed>/<total> ok" or "none" without the review/verdict context, and the verdict text is cut before " by " (FBM-12); wait:owner and blocked of the issue are the second word and the holder of a live claim is shown (FBM-13); the rows are sorted by stage and then by the oldest update (FBM-14); a row counts its failed checks without the review/verdict context and keeps the stage label of the PR (FBM-35); the stage rows count the open, held and failing PRs of each stage in the order of the ranks and keep the oldest update (FBM-36)', () => {
  it('[FBM-10] a PR that closes an issue with stage:green and holds no label shows the stage green and the PR label missing, the same label is ok, another stage label differs, and a stage label with no stage on the issue differs (valid and exceptional)', () => {
    const closing = [GREEN_ISSUE];
    const rows = rowsOf([
      pull({ number: 3610, closing }),
      pull({ number: 3611, closing, labels: ['stage:green'] }),
      pull({ number: 3612, closing, labels: ['stage:red'] }),
      pull({
        number: 3613,
        closing: [{ number: 3025, title: 'no stage here', labels: [] }],
        labels: ['stage:red'],
      }),
      pull({ number: 3614, closing: [{ number: 3026, title: 'no stage here', labels: [] }] }),
    ]);
    expect(rowFor(rows, 3610)).toStrictEqual({
      number: 3610,
      title: 'chore(sync): the sync pack',
      url: 'https://github.com/better-effect/effect/pull/3610',
      author: 'valorkin',
      draft: false,
      issue: 3024,
      stage: 'green',
      extra: [],
      prLabel: 'missing',
      checks: 'none',
      verdict: 'none',
      updatedAt: UPDATED,
    });
    expect(rows.map((row) => [row.number, row.stage, row.prLabel])).toStrictEqual([
      [3610, 'green', 'missing'],
      [3611, 'green', 'ok'],
      [3612, 'green', 'differs'],
      [3613, 'no stage', 'differs'],
      [3614, 'no stage', 'missing'],
    ]);
  });

  it('[FBM-11] the issue comes from the first closing issue, else from the Closes line of the body with its labels read from the issue facts, else it is absent with the stage "no stage" (valid and invalid)', () => {
    const first = rowFor(
      rowsOf([pull({ closing: [GREEN_ISSUE], body: 'Closes #99' })], [issue(99, ['stage:red'])]),
      3610,
    );
    expect(first?.issue).toBe(3024);
    expect(first?.stage).toBe('green');
    const fallback = rowFor(
      rowsOf([pull({ body: 'Closes #1175\n\nmore text' })], [issue(1175, ['stage:code-review'])]),
      3610,
    );
    expect(fallback?.issue).toBe(1175);
    expect(fallback?.stage).toBe('code-review');
    const unknownIssue = rowFor(rowsOf([pull({ body: 'Closes #1175' })]), 3610);
    expect(unknownIssue?.issue).toBe(1175);
    expect(unknownIssue?.stage).toBe('no stage');
    const none = rowFor(rowsOf([pull({ body: 'a text with no closing line' })]), 3610);
    expect(none).toStrictEqual({
      number: 3610,
      title: 'chore(sync): the sync pack',
      url: 'https://github.com/better-effect/effect/pull/3610',
      author: 'valorkin',
      draft: false,
      stage: 'no stage',
      extra: [],
      prLabel: 'missing',
      checks: 'none',
      verdict: 'none',
      updatedAt: UPDATED,
    });
    const notFirstLine = rowFor(rowsOf([pull({ body: 'text\nCloses #1175' })]), 3610);
    expect(notFirstLine?.issue).toBeUndefined();
  });

  it('[FBM-12] the checks text counts the failed first, then the running, then the passed of the total, the review/verdict context is left out of the counts, and the verdict is the text before " by " or none (valid, invalid and exceptional)', () => {
    const checksFor = (checks: PullFacts['checks']): string | undefined =>
      rowFor(rowsOf([pull({ checks })]), 3610)?.checks;
    const verdict = { name: 'review/verdict', state: 'passed' } as const;
    expect(checksFor([...checksOf('passed', 3), ...checksOf('failed', 1), verdict])).toBe(
      '1 failed',
    );
    expect(checksFor(checksOf('passed', 12))).toBe('12/12 ok');
    expect(checksFor([...checksOf('passed', 3), ...checksOf('running', 2)])).toBe('2 run');
    expect(checksFor([...checksOf('failed', 1), ...checksOf('running', 1)])).toBe('1 failed');
    expect(checksFor([{ name: 'review/verdict', state: 'failed' }])).toBe('none');
    expect(
      checksFor([...checksOf('passed', 2), { name: 'review/verdict', state: 'running' }]),
    ).toBe('2/2 ok');
    expect(checksFor([])).toBe('none');
    const verdictFor = (text: string | undefined): string | undefined =>
      rowFor(rowsOf([pull({ verdict: text })]), 3610)?.verdict;
    expect(verdictFor('CHANGES REQUESTED round 1 by grok-4.7')).toBe('CHANGES REQUESTED round 1');
    expect(verdictFor('APPROVED round 1 by grok-4.7')).toBe('APPROVED round 1');
    expect(verdictFor('NOT READY round 2 by a by b')).toBe('NOT READY round 2');
    expect(verdictFor('APPROVED round 3')).toBe('APPROVED round 3');
    expect(verdictFor(undefined)).toBe('none');
  });

  it('[FBM-13] wait:owner and blocked of the issue are shown in that order as extra words, and a live claim on the issue gives held by, while a released claim, an expired claim and a claim on another issue give nobody (valid and exceptional)', () => {
    const withExtra = rowFor(
      rowsOf([
        pull({
          closing: [
            { number: 3024, title: 'x', labels: ['blocked', 'stage:green', 'wait:owner', 'other'] },
          ],
        }),
      ]),
      3610,
    );
    expect(withExtra?.extra).toStrictEqual(['wait:owner', 'blocked']);
    const closingOf = (number: number): PullFacts['closing'] => [issue(number, ['stage:green'])];
    const released = comment(
      204,
      3025,
      'RELEASED stage=green worker=valorkin/mac/hd-worker-1 lease-until=none reason=done run=valorkin/mac/hd-worker-1@20261221T173253Z',
      '2026-12-21T18:00:00Z',
    );
    const rows = rowsOf(
      [
        pull({ number: 1, closing: closingOf(3024) }),
        pull({ number: 2, closing: closingOf(3025) }),
        pull({ number: 3, closing: closingOf(3026) }),
        pull({ number: 4, closing: closingOf(3027) }),
      ],
      [],
      [
        claim(201, 3024, '2026-12-21T19:21:48Z'),
        claim(202, 3025, '2026-12-21T19:21:48Z'),
        released,
        claim(203, 3026, '2026-12-21T18:47:48Z'),
        claim(205, 3099, '2026-12-21T19:21:48Z'),
      ],
    );
    expect(rowFor(rows, 1)?.heldBy).toBe('valorkin/mac/hd-worker-1');
    expect(rowFor(rows, 2)?.heldBy).toBeUndefined();
    expect(rowFor(rows, 3)?.heldBy).toBeUndefined();
    expect(rowFor(rows, 4)?.heldBy).toBeUndefined();
  });

  it('[FBM-14] the rows are sorted by the stage rank merge, code-review, green, red-review, red, plan-review, plan, decide and no stage, then by the oldest update, then by the PR number (valid)', () => {
    const entry = (number: number, stage: string, updatedAt: string): PullFacts =>
      pull({
        number,
        updatedAt,
        body: 'text',
        closing: stage === '' ? [] : [issue(number + 1000, [`stage:${stage}`])],
      });
    const rows = rowsOf([
      entry(901, 'plan', '2026-12-21T10:00:00Z'),
      entry(902, 'merge', '2026-12-21T12:00:00Z'),
      entry(903, 'red', '2026-12-21T09:00:00Z'),
      entry(904, '', '2026-12-21T08:00:00Z'),
      entry(905, 'green', '2026-12-21T15:00:00Z'),
      entry(906, 'green', '2026-12-21T11:00:00Z'),
      entry(907, 'decide', '2026-12-21T07:00:00Z'),
      entry(908, 'code-review', '2026-12-21T06:00:00Z'),
      entry(909, 'red-review', '2026-12-21T05:00:00Z'),
      entry(910, 'plan-review', '2026-12-21T04:00:00Z'),
      entry(911, 'green', '2026-12-21T11:00:00Z'),
    ]);
    expect(rows.map((row) => row.number)).toStrictEqual([
      902, 908, 906, 911, 905, 909, 903, 910, 901, 907, 904,
    ]);
    expect(rowsOf([])).toStrictEqual([]);
  });

  it('[FBM-35] failedChecks counts the failed checks without the review/verdict context and is absent when there is none, and prStage is the stage label of the PR and is absent when the PR has no stage label (valid and exceptional)', () => {
    const closing = [GREEN_ISSUE];
    const verdict = { name: 'review/verdict', state: 'failed' } as const;
    const rows = rowsOf([
      pull({
        number: 1,
        closing,
        labels: ['stage:red', 'size:s'],
        checks: [...checksOf('failed', 2), ...checksOf('passed', 3), verdict],
      }),
      pull({ number: 2, closing, checks: checksOf('passed', 2) }),
      pull({ number: 3, closing, checks: [verdict] }),
      pull({ number: 4, closing, checks: checksOf('running', 1) }),
    ]);
    expect(rowFor(rows, 1)?.failedChecks).toBe(2);
    expect(rowFor(rows, 1)?.prStage).toBe('red');
    for (const number of [2, 3, 4]) {
      expect(rowFor(rows, number), String(number)).not.toHaveProperty('failedChecks');
      expect(rowFor(rows, number), String(number)).not.toHaveProperty('prStage');
    }
  });

  it('[FBM-36] the stage rows give one row for each stage in the order of the ranks and then no stage and each other stage, with the open, held and failing counts and the oldest update, and a stage with no PR has no oldest update (valid and exceptional)', () => {
    const entry = (number: number, stage: string, fields: Partial<PullRow>): PullRow => ({
      number,
      title: 'title',
      url: `https://github.com/better-effect/effect/pull/${String(number)}`,
      author: 'valorkin',
      draft: false,
      stage,
      extra: [],
      prLabel: 'ok',
      checks: 'none',
      verdict: 'none',
      updatedAt: UPDATED,
      ...fields,
    });
    const zero = (stage: string): object => ({ stage, open: 0, held: 0, failing: 0 });
    expect(
      stageRows([
        entry(1, 'merge', { updatedAt: '2026-12-21T10:00:00Z', heldBy: 'w' }),
        entry(2, 'merge', { updatedAt: '2026-12-21T09:00:00Z', failedChecks: 1 }),
        entry(3, 'green', { failedChecks: 2, heldBy: 'w' }),
        entry(4, 'no stage', {}),
        entry(5, 'weird', { updatedAt: '2026-12-21T07:00:00Z' }),
      ]),
    ).toStrictEqual([
      { stage: 'merge', open: 2, held: 1, failing: 1, oldest: '2026-12-21T09:00:00Z' },
      zero('code-review'),
      { stage: 'green', open: 1, held: 1, failing: 1, oldest: UPDATED },
      zero('red-review'),
      zero('red'),
      zero('plan-review'),
      zero('plan'),
      zero('decide'),
      { stage: 'no stage', open: 1, held: 0, failing: 0, oldest: UPDATED },
      { stage: 'weird', open: 1, held: 0, failing: 0, oldest: '2026-12-21T07:00:00Z' },
    ]);
    expect(stageRows([]).map((row) => row.stage)).toStrictEqual([
      'merge',
      'code-review',
      'green',
      'red-review',
      'red',
      'plan-review',
      'plan',
      'decide',
      'no stage',
    ]);
    expect(stageRows([]).every((row) => row.open === 0 && !('oldest' in row))).toBe(true);
  });
});
