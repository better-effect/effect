import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { candidates, chooseWhole } from '../src/index.ts';
import type { Board, Comment, Details, Issue, Pick, Progress } from '../src/index.ts';
import { startedOrder } from '../src/choose-started.ts';
import { toIssue } from '../src/tracker-rows.ts';
import { valueOf } from './support/results.ts';
import {
  board,
  details,
  issue,
  LUNA,
  outcomeOf,
  pull,
  resolved,
  said,
  verdict,
} from './support/pick-board.ts';

const AT = '2026-12-12T10:00:00Z';
const LATER = '2026-12-12T11:00:00Z';
const PLANNER = 'planner=octo/mbp/w-9 model=claude-opus-5-6';
const CLAIM = `CLAIM stage=plan worker=octo/mbp/w-9 lease-until=${AT}`;
const RELEASED = 'RELEASED stage=plan worker=octo/mbp/w-9 lease-until=none reason=stopped';
const PLAN_READY = said(AT, `PLAN READY round=1 ${PLANNER}`);
const REFUSED = verdict(LATER, 'CHANGES_REQUESTED', 'plan-review');
const TRIED = [said(AT, CLAIM), said(LATER, RELEASED)];

function line(number: number, stage: string, priority: string, comments?: number): Issue {
  const made = {
    ...issue(number, [`stage:${stage}`, `priority:${priority}`]),
    blocking: priority === 'P3' ? 1 : 0,
  };
  return comments === undefined ? made : { ...made, comments };
}

interface Told {
  readonly picks: readonly Pick[];
  readonly progress: ReadonlyMap<number, Progress>;
}

async function told(
  found: Board,
  from: Details,
  { startedFirst = true, limit = 20 }: { startedFirst?: boolean; limit?: number } = {},
): Promise<Told> {
  const progress = new Map<number, Progress>();
  const trace = {
    skip: () => undefined,
    conflict: () => undefined,
    progress: (number: number, known: Progress) => void progress.set(number, known),
  };
  const picks = valueOf(
    await runOp(
      chooseWhole(found, LUNA, from, limit, trace, undefined, undefined, undefined, startedFirst),
    ),
  );
  return { picks, progress };
}

function numbersOf({ picks }: Told): readonly number[] {
  return picks.map((pick) => pick.number);
}

function counted(from: Details): { readonly from: Details; readonly read: Set<number> } {
  const read = new Set<number>();
  return {
    read,
    from: {
      ...from,
      comments: (number, linked, fresh) => {
        read.add(number);
        return from.comments(number, linked, fresh);
      },
    },
  };
}

describe('started items first: unit tests generated from this BDD description: Given a board with lines that came back from a review, lines that somebody started and lines that nobody touched, When the pick list is asked for started items first, Then a line with an open PR stays first, a new P0 follows, then a line that came back, then a started line by the stage closest to done, then a fresh line, also when the fresh lines have a higher priority and fill the page; a fresh line is still listed; and without the option, with no comment count or with an untrusted marker the old order holds; and the reads for the order use the width of the caller', () => {
  const issues = [
    line(1, 'plan', 'P1', 0),
    line(2, 'plan', 'P2', 2),
    line(3, 'plan', 'P3', 2),
    line(4, 'plan-review', 'P2', 1),
    line(5, 'plan', 'P0', 0),
    line(6, 'red', 'P3', 3),
    line(7, 'code-review', 'P3', 3),
  ];
  const comments = new Map<number, readonly Comment[]>([
    [2, TRIED],
    [3, [PLAN_READY, REFUSED]],
    [4, [PLAN_READY]],
    [6, [PLAN_READY]],
  ]);
  const found = board(issues, [pull(70, 7)]);

  it('[SFP-01] the order is PR, new P0, came back, started by stage, fresh, and each pick names its progress (valid)', async () => {
    const all = await told(found, details(comments));
    expect(numbersOf(all)).toStrictEqual([7, 5, 3, 6, 4, 2, 1]);
    expect(all.picks.map((pick) => pick.progress)).toStrictEqual([
      'started',
      'fresh',
      'returned',
      'started',
      'started',
      'started',
      'fresh',
    ]);
    expect(all.progress.get(3)).toBe('returned');
    expect(all.progress.size).toBe(issues.length);
  });

  it('[SFP-02] without the option the priority decides, no comment is read for the order and no pick names a progress (valid)', async () => {
    const old = await told(found, details(comments), { startedFirst: false });
    expect(numbersOf(old)).toStrictEqual([7, 5, 1, 4, 2, 6, 3]);
    expect(old.picks.every((pick) => !Object.hasOwn(pick, 'progress'))).toBe(true);
    expect(old.progress.size).toBe(0);
  });

  it('[SFP-03] a P3 plan that came back is on the first page also behind more fresh P1 plans than the page holds, and the page goes on with fresh lines (valid)', async () => {
    const fresh = Array.from({ length: 30 }, (_, index) => line(100 + index, 'plan', 'P1', 0));
    const many = board([...fresh, line(3, 'plan', 'P3', 2)]);
    const page = await told(many, details(comments), { limit: 5 });
    expect(numbersOf(page)).toStrictEqual([3, 100, 101, 102, 103]);
  });

  it('[SFP-04] a plan with no comment or no known count is fresh and costs no read, and a red with no known count is started (valid, invalid)', async () => {
    const plans = [line(10, 'plan', 'P2', 0), line(11, 'plan', 'P2'), line(12, 'red', 'P3')];
    const { from, read } = counted(details());
    const all = await told(board(plans), from, { limit: 1 });
    expect(numbersOf(all)).toStrictEqual([12]);
    expect(Object.fromEntries(all.progress)).toStrictEqual({
      10: 'fresh',
      11: 'fresh',
      12: 'started',
    });
    const { from: again, read: once } = counted(details(comments));
    await told(board([line(2, 'plan', 'P2', 2)]), again);
    expect(once.has(2)).toBe(true);
    expect(read.size).toBeGreaterThan(0);
  });

  it('[SFP-05] a red with its tests handed off and a green with its code handed off came back, also with an open PR, and a review never did (valid, exceptional)', async () => {
    const back = [
      line(20, 'red', 'P2', 1),
      line(21, 'green', 'P2', 1),
      line(22, 'red-review', 'P2', 1),
      line(23, 'green', 'P2', 1),
    ];
    const marks = new Map<number, readonly Comment[]>([
      [20, [said(AT, 'RED READY worker=octo/mbp/w-9 model=claude-opus-5-6 sha=a')]],
      [21, [said(AT, 'GREEN READY worker=octo/mbp/w-9 model=claude-opus-5-6 sha=a')]],
      [22, [said(AT, 'RED READY worker=octo/mbp/w-9 model=claude-opus-5-6 sha=a')]],
      [23, [said(AT, 'RED READY worker=octo/mbp/w-9 model=claude-opus-5-6 sha=a')]],
    ]);
    const pulls = [pull(121, 21), pull(122, 22), pull(123, 23)];
    const { progress } = await told(board(back, pulls), details(marks));
    expect(Object.fromEntries(progress)).toStrictEqual({
      20: 'returned',
      21: 'returned',
      22: 'started',
      23: 'started',
    });
  });

  it('[SFP-06] a marker of an outsider and comments that cannot be read leave a plan fresh (invalid, exceptional)', async () => {
    const plans = [line(30, 'plan', 'P1', 0), line(31, 'plan', 'P2', 1), line(32, 'plan', 'P2', 1)];
    const marks = new Map<number, readonly Comment[]>([[31, [said(AT, CLAIM, false)]]]);
    const { progress, picks } = await told(board(plans), details(marks));
    expect(new Set(progress.values())).toStrictEqual(new Set(['fresh']));
    expect(picks.map((pick) => pick.number)).toStrictEqual([30, 31, 32]);
  });

  it('[SFP-08] the comments are read as many at a time as the caller allows, and 8 at a time with no width (valid, exceptional)', async () => {
    const plans = Array.from({ length: 30 }, (_, index) => line(200 + index, 'plan', 'P2', 1));
    const peakOf = async (width?: number): Promise<number> => {
      const open = { now: 0, peak: 0 };
      const slow: Details = {
        ...details(),
        comments: () =>
          op('slow')(async (ctx) => {
            open.now += 1;
            open.peak = Math.max(open.peak, open.now);
            await ctx.sleep(1);
            open.now -= 1;
            return [];
          }),
      };
      const order = await runOp(startedOrder(candidates(board(plans), LUNA), slow, width));
      expect(valueOf(order).listed).toHaveLength(plans.length);
      return open.peak;
    };
    expect(await peakOf(3)).toBe(3);
    expect(await peakOf()).toBe(8);
  });

  it('[SFP-07] the board row gives the count of comments only when it holds one, and the pick tool keeps its own order (valid, invalid)', async () => {
    expect(toIssue({ number: 1, comments: 4 }).comments).toBe(4);
    for (const row of [{ number: 1 }, { number: 1, comments: 'x' }]) {
      expect(toIssue(row)).not.toHaveProperty('comments');
    }
    const sources = {
      board: () => op('board')(async () => Promise.resolve(found)),
      details: () => ({ ...details(comments), checksDone: () => resolved(true) }),
    };
    const args = ['--worker', 'w', '--model', LUNA.model, '--states', 'plan'];
    const { lines } = await outcomeOf(args, sources);
    expect(lines.map((text) => text.split(' ', 1)[0])).toStrictEqual(['#5', '#1', '#2', '#3']);
  });
});
