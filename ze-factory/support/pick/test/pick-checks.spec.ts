import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose } from '../src/index.ts';
import type { Board, Comment, Details, PullRequest, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-18T10:00:00Z');
const HEAD = 'a'.repeat(40);
const PULL: PullRequest = {
  number: 70,
  draft: false,
  branch: 'issue-1',
  headSha: HEAD,
  body: 'Closes #1',
  trusted: true,
  sameRepository: true,
};
const READY: Comment = {
  createdAt: '2026-12-18T09:30:00Z',
  body: 'GREEN READY round=1 worker=author-1 model=claude-opus-5-5 sha=abc',
  trusted: true,
};
const REVIEWER: Worker = {
  id: 'reviewer',
  model: 'gpt-6-luna',
  vendor: 'openai',
  states: ['code-review', 'merge'],
};

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

async function picked(details: Partial<Details>, stage = 'code-review'): Promise<number> {
  const board: Board = {
    issues: [
      {
        number: 1,
        title: 't',
        labels: [`stage:${stage}`],
        createdAt: '2026-12-01',
        body: '',
        blockedBy: 0,
        blocking: 0,
      },
    ],
    pulls: [PULL],
    claimRefs: new Set(),
    now: NOW,
  };
  const all: Details = {
    comments: () => resolved([READY]),
    checksDone: () => resolved(false),
    blockers: () => resolved([]),
    ...details,
  };
  const picks = valueOf(await runOp(choose(board, REVIEWER, all, 5)));
  return new Set(picks.map((pick) => pick.number)).size;
}

describe('the checks of a PR in the pick: unit tests generated from this BDD description: Given a PR in code review or in merge whose checks are not done, When the pick lists the items, Then the PR is not listed (PCK-01), and a PR with a conflict is listed, because GitHub starts no check for it and a worker must return it (PCK-02)', () => {
  it('[PCK-01] [regression] a PR whose checks are not done is not listed, and one whose checks are done is (valid, invalid)', async () => {
    expect(await picked({})).toBe(0);
    expect(await picked({ conflicted: () => resolved(false) })).toBe(0);
    expect(await picked({ checksDone: () => resolved(true) })).toBe(1);
  });

  it('[PCK-02] a PR with a conflict is listed in code review and in merge, also when no check is done (exceptional)', async () => {
    expect(await picked({ conflicted: () => resolved(true) })).toBe(1);
    expect(await picked({ conflicted: () => resolved(true) }, 'merge')).toBe(1);
  });
});
