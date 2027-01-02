import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { candidates } from '../src/model.ts';
import type { Board, Details, Issue } from '../src/model.ts';
import { pickableIn } from '../src/pickable.ts';
import { valueOf } from './support/results.ts';

const AUTHOR = ['stage:plan', 'stage:red', 'stage:green'];
const REVIEW = ['stage:plan-review', 'stage:red-review', 'stage:code-review', 'stage:merge'];

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

const DETAILS: Details = {
  comments: () => resolved([]),
  checksDone: () => resolved(true),
  blockers: () => resolved([]),
};

function issue(number: number, labels: readonly string[]): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt: '2026-12-01T00:00:00Z',
    body: '',
    blockedBy: 0,
    blocking: 0,
  };
}

function boardOf(stages: readonly string[]): Board {
  return {
    issues: stages.flatMap((stage, index) => [
      issue(10 + index, [stage, 'kind:person-built']),
      issue(20 + index, [stage]),
    ]),
    pulls: [],
    claimRefs: new Set<string>(),
    now: Date.parse('2026-12-27T10:00:00Z'),
  };
}

function offered(board: Board): readonly number[] {
  return candidates(board, undefined)
    .map((candidate) => candidate.issue.number)
    .toSorted((left, right) => left - right);
}

describe('issues that a person builds: the pick offers them for a review only', () => {
  it('[PBX-01] an issue that a person builds is not offered in plan, red and green (valid)', () => {
    expect(offered(boardOf(AUTHOR))).toStrictEqual([20, 21, 22]);
  });

  it('[PBX-02] [regression] an issue that a person builds is offered in plan review, red review, code review and merge (valid)', () => {
    expect(offered(boardOf(REVIEW))).toStrictEqual([10, 11, 12, 13, 20, 21, 22, 23]);
  });

  it('[PBX-03] the count of the issues to plan leaves out one that a person builds (valid)', async () => {
    const found = valueOf(await run(pickableIn(boardOf(['stage:plan']), DETAILS, 'plan')));
    expect(found.map((candidate) => candidate.issue.number)).toStrictEqual([20]);
  });
});
