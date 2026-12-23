import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose } from '../src/index.ts';
import type { Board, Comment, Details, Issue, PullRequest, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const MIN = 60_000;
const REVIEWER: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['code-review'],
};

function iso(offset: number): string {
  return new Date(NOW + offset).toISOString();
}

const ISSUE: Issue = {
  number: 1,
  title: 'issue 1',
  labels: ['stage:code-review'],
  createdAt: '2026-12-01',
  body: '',
  blockedBy: 0,
  blocking: 0,
};
const PULL: PullRequest = {
  number: 30,
  draft: false,
  branch: 'issue-1',
  headSha: 'sha-30',
  body: 'Closes #1',
  trusted: true,
  sameRepository: true,
};

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function detailsOf(comments: readonly Comment[]): Details {
  return {
    comments: () => resolved(comments),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
  };
}

function at(offset: number, body: string, trusted = true): Comment {
  return { createdAt: iso(offset), body, trusted };
}

function ready(offset: number, round: number): Comment {
  return at(
    offset,
    `GREEN READY round=${String(round)} worker=author-1 model=claude-opus-5-5 sha=abc`,
  );
}

function claim(offset: number, worker: string): Comment {
  return at(
    offset,
    `CLAIM stage=code-review worker=${worker} model=m lease-until=${iso(offset + 30 * MIN)}`,
  );
}

function changes(offset: number, extra: string): Comment {
  return at(offset, `VERDICT: CHANGES_REQUESTED\nstage=code-review ${extra} sha=abc`);
}

async function listed(comments: readonly Comment[], worker: Worker = REVIEWER): Promise<boolean> {
  const board: Board = { issues: [ISSUE], pulls: [PULL], claimRefs: new Set(), now: NOW };
  const picks = valueOf(await runOp(choose(board, worker, detailsOf(comments), 5)));
  return picks.length === 1;
}

function cycles(count: number, first: string): readonly Comment[] {
  const rounds = Array.from({ length: count }, (_, index) => [
    ready(-100 * MIN + index * 10 * MIN, index + 1),
    changes(-95 * MIN + index * 10 * MIN, `reviewer=${index === 0 ? first : 'other'}`),
  ]).flat();
  return [...rounds, ready(-100 * MIN + count * 10 * MIN, count + 1)];
}

describe('pick late round bar: unit tests generated from this BDD description: Given a review stage with claims and verdicts of several workers, When the pick lists the stage for a reviewer from round 3 on, Then only a verdict of the stage that names the reviewer bars it, a claim that ended with no verdict does not, verdicts of other stages do not count for the round, and a waived verdict counts only in a waiver run', () => {
  it('[PK-90] a reviewer that claimed and crashed in round 3 of the stage is still listed (valid)', async () => {
    const crashed = [claim(-92 * MIN, 'worker-1'), claim(-82 * MIN, 'worker-1')];
    expect(await listed([...crashed, ...cycles(2, 'other')])).toBe(true);
  });

  it('[PK-91] a reviewer that wrote a verdict of the stage in an earlier round is barred from round 3 (invalid)', async () => {
    expect(await listed(cycles(2, 'worker-1'))).toBe(false);
    expect(await listed(cycles(1, 'worker-1'))).toBe(true);
  });

  it('[PK-92] verdicts of other stages do not count for the round (valid)', async () => {
    const other = [0, 1].map((index) =>
      at(
        -99 * MIN + index * MIN,
        'VERDICT: CHANGES_REQUESTED\nstage=red-review reviewer=worker-1 sha=abc',
      ),
    );
    expect(await listed([...other, ...cycles(1, 'other')])).toBe(true);
  });

  it('[PK-93] a verdict with no stage field takes the stage of the newest author marker, and with no reviewer field the worker of the newest claim (exceptional)', async () => {
    const bare = (offset: number): Comment => at(offset, 'VERDICT: CHANGES_REQUESTED');
    const flow = (worker: string): readonly Comment[] => [
      ready(-100 * MIN, 1),
      claim(-98 * MIN, worker),
      bare(-95 * MIN),
      ready(-90 * MIN, 2),
      claim(-88 * MIN, 'other'),
      bare(-85 * MIN),
      ready(-80 * MIN, 3),
    ];
    expect(await listed(flow('worker-1'))).toBe(false);
    expect(await listed(flow('other'))).toBe(true);
  });

  it('[PK-94] a waived approved verdict ends the review only for a worker of a waiver run, and an approved verdict that is not waived ends nothing (valid, invalid)', async () => {
    const waived = at(
      -10 * MIN,
      'VERDICT: APPROVED\nstage=code-review reviewer=other independence=waived sha=abc',
    );
    const comments = [ready(-20 * MIN, 1), waived];
    expect(await listed(comments)).toBe(true);
    expect(await listed(comments, { ...REVIEWER, sameVendorAllowed: true })).toBe(false);
    const plain = at(-10 * MIN, 'VERDICT: APPROVED\nstage=code-review reviewer=other sha=abc');
    expect(await listed([ready(-20 * MIN, 1), plain])).toBe(true);
    expect(await listed([ready(-20 * MIN, 1), changes(-10 * MIN, 'reviewer=other')])).toBe(false);
  });
});
