import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { choose } from '../src/index.ts';
import type {
  Blocker,
  Board,
  Comment,
  Details,
  Issue,
  Pick,
  PullRequest,
  Worker,
} from '../src/index.ts';
import { WARM_CONCURRENCY, WARM_LIMIT } from '../src/choose-warm.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const WORKER: Worker = {
  id: 'worker-1',
  model: 'claude-sonnet-5-5',
  vendor: 'Anthropic',
  states: ['plan'],
};

function issue(number: number, blockedBy = 0): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels: ['stage:plan'],
    createdAt: '2026-12-01',
    body: '',
    blockedBy,
    blocking: 0,
  };
}

function pull(number: number, signals?: PullRequest['signals'], draft = false): PullRequest {
  return {
    number: 1000 + number,
    draft,
    branch: `issue-${String(number)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(number)}`,
    trusted: true,
    sameRepository: true,
    ...(signals === undefined ? {} : { signals }),
  };
}

function boardOf(count: number, pulls: readonly PullRequest[] = [], blockedBy = 0): Board {
  return {
    issues: Array.from({ length: count }, (_, index) => issue(index + 1, blockedBy)),
    pulls,
    claimRefs: new Set(),
    now: NOW,
  };
}

interface Meter {
  readonly details: Details;
  readonly commentReads: () => readonly string[];
  readonly blockerReads: () => readonly number[];
  readonly conflictReads: () => readonly number[];
  readonly peak: () => number;
}

function meter(options: {
  readonly blockers?: readonly Blocker[];
  readonly withConflicts?: boolean;
  readonly conflicted?: ReadonlySet<number>;
}): Meter {
  const comments: string[] = [];
  const blockers: number[] = [];
  const conflicts: number[] = [];
  let active = 0;
  let peak = 0;
  const busy = async <A>(ctx: { sleep: (ms: number) => Promise<void> }, value: A): Promise<A> => {
    active += 1;
    peak = Math.max(peak, active);
    await ctx.sleep(1);
    active -= 1;
    return value;
  };
  const found: Details = {
    comments: (number, _pull, fresh) =>
      op('comments')(async (ctx) => {
        comments.push(`${String(number)}:${String(fresh === true)}`);
        return busy<readonly Comment[]>(ctx, []);
      }),
    checksDone: () => op('checks')(async () => Promise.resolve(true)),
    blockers: (number) =>
      op('blockers')(async (ctx) => {
        blockers.push(number);
        return busy(ctx, options.blockers ?? []);
      }),
  };
  const details: Details =
    options.withConflicts === true
      ? {
          ...found,
          conflicted: (target) =>
            op('conflicted')(async (ctx) => {
              conflicts.push(target.number);
              return busy(ctx, options.conflicted?.has(target.number) === true);
            }),
        }
      : found;
  return {
    details,
    commentReads: () => comments,
    blockerReads: () => blockers,
    conflictReads: () => conflicts,
    peak: () => peak,
  };
}

async function chosen(
  board: Board,
  details: Details,
  limit = 100,
  warmWidth?: number,
): Promise<readonly Pick[]> {
  const made = choose(board, WORKER, details, limit, undefined, undefined, {}, warmWidth);
  return valueOf(await runOp(made));
}

const byNumber = (a: number, b: number): number => a - b;

const numbers = (picks: readonly Pick[]): readonly number[] => picks.map((pick) => pick.number);

describe('pick details warm-up: unit tests generated from this BDD description: Given a ranked list of candidates and details whose reads are slow, When the pick chooses, Then the comments and the blockers of the claimed candidates and of the first candidates of the list are read at the same time up to a bound, each item is read once, a blocker is read only for an item that has one, the picks are the same as with a serial read, and a caller can set the bound', () => {
  it('[PK-127] reads the comments of many candidates at the same time within the bound and reads each item once (valid)', async () => {
    const reads = meter({});
    const found = await chosen(boardOf(12), reads.details);
    expect(numbers(found).toSorted(byNumber)).toStrictEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    expect(found).toHaveLength(12);
    expect(reads.peak()).toBeGreaterThan(1);
    expect(reads.peak()).toBeLessThanOrEqual(WARM_CONCURRENCY);
    expect(reads.commentReads().toSorted()).toStrictEqual(
      Array.from({ length: 12 }, (_, index) => `${String(index + 1)}:false`).toSorted(),
    );
    expect(reads.blockerReads()).toStrictEqual([]);
  });

  it('[PK-128] reads the blockers only for items that have one, and skips an item whose blocker is open (valid, invalid)', async () => {
    const open: Blocker = { number: 99, open: true, labels: ['kind:feature'] };
    const blocked = meter({ blockers: [open] });
    expect(await chosen(boardOf(3, [], 1), blocked.details)).toStrictEqual([]);
    expect(blocked.blockerReads().toSorted(byNumber)).toStrictEqual([1, 2, 3]);
    const free = meter({ blockers: [open] });
    expect(numbers(await chosen(boardOf(3), free.details)).toSorted(byNumber)).toStrictEqual([
      1, 2, 3,
    ]);
    expect(free.blockerReads()).toStrictEqual([]);
  });

  it('[PK-129] reads every item once when the list is longer than the warm-up size, and returns the picks of the list in order (exceptional)', async () => {
    const count = WARM_LIMIT + 5;
    const reads = meter({});
    const found = await chosen(boardOf(count), reads.details, count);
    expect(found).toHaveLength(count);
    expect(reads.commentReads()).toHaveLength(count);
    expect(new Set(reads.commentReads()).size).toBe(count);
  });

  it('[PK-154] a wider bound reads more items at the same time, and the picks and the reads stay the same (valid)', async () => {
    const usual = meter({});
    const wide = meter({});
    const board = boardOf(WARM_LIMIT);
    const picks = await chosen(board, usual.details);
    expect(await chosen(board, wide.details, 100, 25)).toStrictEqual(picks);
    expect(usual.peak()).toBeLessThanOrEqual(WARM_CONCURRENCY);
    expect(wide.peak()).toBeGreaterThan(WARM_CONCURRENCY);
    expect(wide.peak()).toBeLessThanOrEqual(25);
    expect(wide.commentReads().toSorted()).toStrictEqual(usual.commentReads().toSorted());
  });

  it('[PK-155] a bound of one reads one item after another, and a blocked list still gives no pick (invalid, exceptional)', async () => {
    const reads = meter({});
    expect(await chosen(boardOf(5), reads.details, 100, 1)).toHaveLength(5);
    expect(reads.peak()).toBe(1);
    const open: Blocker = { number: 99, open: true, labels: ['kind:feature'] };
    const blocked = meter({ blockers: [open] });
    expect(await chosen(boardOf(5, [], 1), blocked.details, 100, 25)).toStrictEqual([]);
  });

  it('[PK-130] the limit of picks still applies when the details are warmed (exceptional)', async () => {
    const reads = meter({});
    const found = await chosen(boardOf(10), reads.details, 3);
    expect(found).toHaveLength(3);
  });
});

describe('pick conflict check: unit tests generated from this BDD description: Given open PRs whose conflict state is unknown, known or a draft, When the pick ranks the candidates, Then the unknown PRs are asked at the same time within the bound, a known conflict and a draft are not asked, the conflicted items come first, and a details object with no conflict read ranks by the known signals only', () => {
  const unknown: PullRequest['signals'] = {
    failed: false,
    running: false,
    approved: false,
    conflict: undefined,
  };

  it('[PK-131] asks the unknown PRs together, puts the conflicted items first and keeps the other order (valid)', async () => {
    const pulls = Array.from({ length: 10 }, (_, index) => pull(index + 1, unknown));
    const reads = meter({ withConflicts: true, conflicted: new Set([1007, 1003]) });
    const found = await chosen(boardOf(10, pulls), reads.details);
    expect(numbers(found).slice(0, 2).toSorted(byNumber)).toStrictEqual([3, 7]);
    expect(reads.conflictReads().toSorted(byNumber)).toStrictEqual(
      pulls.map((each) => each.number).toSorted(byNumber),
    );
    expect(reads.peak()).toBeGreaterThan(1);
    expect(reads.peak()).toBeLessThanOrEqual(WARM_CONCURRENCY);
  });

  it('[PK-132] does not ask a draft or a PR whose conflict is already known, and lists a known conflict first (invalid)', async () => {
    const pulls = [
      pull(1, { failed: false, running: false, approved: false, conflict: true }),
      pull(2, { failed: false, running: false, approved: false, conflict: false }),
      pull(3, unknown, true),
    ];
    const reads = meter({ withConflicts: true, conflicted: new Set([1003]) });
    const found = await chosen(boardOf(3, pulls), reads.details);
    expect(reads.conflictReads()).toStrictEqual([]);
    expect(numbers(found)[0]).toBe(1);
  });

  it('[PK-133] ranks by the known signals only when the details have no conflict read (exceptional)', async () => {
    const pulls = [
      pull(1, unknown),
      pull(2, { failed: false, running: false, approved: false, conflict: true }),
    ];
    const reads = meter({});
    const found = await chosen(boardOf(2, pulls), reads.details);
    expect(numbers(found)[0]).toBe(2);
    expect(found).toHaveLength(2);
  });
});
