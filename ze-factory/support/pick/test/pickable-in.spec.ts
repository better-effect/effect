import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { pickableIn } from '../src/pickable.ts';
import type { Blocker, Board, Details, Issue } from '../src/model.ts';
import { valueOf } from './support/results.ts';

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function issue(number: number, labels: readonly string[], blockedBy = 0): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt: '2026-12-01T00:00:00Z',
    body: '',
    blockedBy,
    blocking: 0,
  };
}

function boardOf(issues: readonly Issue[], claimRefs: readonly string[] = []): Board {
  return {
    issues,
    pulls: [],
    claimRefs: new Set(claimRefs),
    now: Date.parse('2026-12-23T10:00:00Z'),
  };
}

function detailsOf(
  blockers: ReadonlyMap<number, readonly Blocker[]>,
  reads: number[] = [],
): Details {
  return {
    comments: () => resolved([]),
    checksDone: () => resolved(true),
    blockers: (number) => {
      reads.push(number);
      return resolved(blockers.get(number) ?? []);
    },
  };
}

async function numbersIn(
  board: Board,
  details: Details,
  state = 'plan',
): Promise<readonly number[]> {
  const found = valueOf(await run(pickableIn(board, details, state)));
  return found.map((candidate) => candidate.issue.number);
}

describe('pickable in a stage: unit tests generated from this BDD description: Given a board and the reader of the blockers of an issue, When the issues that a worker could pick in one stage are counted by the rules of the pick, Then an issue with the stage label counts unless it waits for a person, is an epic, a tracking page or a polish issue, has two stage labels, or has an open dependency that is no decision, a live claim does not change the count, and the blockers of an issue with no dependency are never read', () => {
  it('[PKP-01] the issues with the label of the stage, no wait, no skipped kind and no dependency are counted, and the other stages are not (valid)', async () => {
    const board = boardOf([
      issue(1, ['stage:plan']),
      issue(2, ['stage:plan', 'priority:P1']),
      issue(3, ['stage:plan-review']),
      issue(4, ['stage:red']),
      issue(5, []),
    ]);
    expect(await numbersIn(board, detailsOf(new Map()))).toStrictEqual(
      expect.arrayContaining([1, 2]),
    );
    expect(await numbersIn(board, detailsOf(new Map()))).toHaveLength(2);
    expect(await numbersIn(board, detailsOf(new Map()), 'red')).toStrictEqual([4]);
  });

  it('[PKP-02] a wait:owner issue, an epic, a tracking page, a polish issue and an issue with two stage labels are not counted (invalid)', async () => {
    const board = boardOf([
      issue(1, ['stage:plan', 'wait:owner']),
      { ...issue(7, ['stage:plan', 'priority:P3', 'wait:batch']), blocking: 1 },
      issue(8, ['stage:plan', 'wait:batch']),
      issue(2, ['stage:plan', 'epic']),
      issue(3, ['stage:plan', 'kind:tracking']),
      issue(4, ['stage:plan', 'kind:process-polish']),
      issue(5, ['stage:plan', 'stage:red']),
      issue(6, ['stage:plan']),
    ]);
    expect(await numbersIn(board, detailsOf(new Map()))).toStrictEqual([6]);
  });

  it('[PKP-03] an open dependency that is no decision blocks, an open decision dependency and a closed dependency do not, and an unreadable dependency list blocks (valid, invalid, exceptional)', async () => {
    const board = boardOf([
      issue(1, ['stage:plan'], 1),
      issue(2, ['stage:plan'], 1),
      issue(3, ['stage:plan'], 1),
      issue(4, ['stage:plan'], 1),
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [{ number: 90, open: true, labels: ['scope:x'] }]],
      [2, [{ number: 91, open: true, labels: ['kind:decision'] }]],
      [3, [{ number: 92, open: false, labels: ['scope:x'] }]],
    ]);
    expect(await numbersIn(board, detailsOf(blockers))).toStrictEqual([2, 3]);
  });

  it('[PKP-04] a live claim ref does not change the count, and the blockers of an issue with no dependency are not read (valid)', async () => {
    const reads: number[] = [];
    const board = boardOf(
      [issue(1, ['stage:plan']), issue(2, ['stage:plan'], 1)],
      ['claim/plan-1'],
    );
    const found = await numbersIn(board, detailsOf(new Map(), reads));
    expect(found).toStrictEqual([1]);
    expect(reads).toStrictEqual([2]);
    const alone = await numbersIn(
      boardOf([issue(1, ['stage:plan'])], ['claim/plan-1']),
      detailsOf(new Map(), reads),
    );
    expect(alone).toStrictEqual([1]);
  });

  it('[PKP-05] an empty board and a stage that no issue holds give an empty list (exceptional)', async () => {
    expect(await numbersIn(boardOf([]), detailsOf(new Map()))).toStrictEqual([]);
    expect(
      await numbersIn(boardOf([issue(1, ['stage:plan'])]), detailsOf(new Map()), 'merge'),
    ).toStrictEqual([]);
  });
});
