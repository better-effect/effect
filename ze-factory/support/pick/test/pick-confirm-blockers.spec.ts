import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import { BOARD_MAX_AGE, choose, NO_TRUSTED_LOGINS, OWN_HINT, PickError } from '../src/index.ts';
import type { Board, Cache, GhFailure, Issue, Pick, PickTrace, Worker } from '../src/index.ts';
import { PICK_DETAILS, trackerDetails, trackerSources } from '../src/tracker.ts';
import type { DetailsOptions } from '../src/tracker.ts';
import { board, FUTURE, issue, LUNA } from './support/pick-board.ts';
import { valueOf } from './support/results.ts';

interface Asked {
  readonly key: string;
  readonly maxAge: number | undefined;
}

interface Given {
  readonly board: Board;
  readonly live: string | undefined;
  readonly second?: string;
  readonly comments?: string;
  readonly worker?: Worker;
  readonly limit?: number;
}

interface Listed {
  readonly picks: readonly Pick[];
  readonly asked: readonly Asked[];
  readonly skipped: readonly string[];
}

function row(label: string): string {
  return JSON.stringify({ number: 9, state: 'open', labels: [label] });
}

const DECISION = row('kind:decision');
const FEATURE = row('kind:feature');
const NOW_KEY = 'o/r/blockers-now-1';
const SECOND_NOW_KEY = 'o/r/blockers-now-2';
const CATEGORIES: readonly string[] = ['facts', 'criteria', 'standards', 'design'].map(
  (category) => `plan-review:${category}`,
);

function blockerRow(number: number, state: string, labels: readonly string[] = []): string {
  return JSON.stringify({ number, state, labels });
}

function line(number: number, state: string, blockedBy = 0): Issue {
  return { ...issue(number, [`stage:${state}`]), blockedBy };
}

function claimRow(stage: string): string {
  return JSON.stringify({
    created_at: '2026-12-12T19:50:00Z',
    body: `CLAIM stage=${stage} worker=worker-1 model=gpt-6-luna lease-until=${FUTURE}`,
    trusted: true,
  });
}

function cacheOf(given: Given, asked: Asked[]): Cache {
  const answer = (key: string): string | undefined => {
    if (key.includes('/comments-')) return given.comments ?? '';
    if (key === SECOND_NOW_KEY && given.second !== undefined) return given.second;
    return key.includes('/blockers-now-') ? given.live : DECISION;
  };
  return {
    remember: (key, maxAge) =>
      op<{ errors: GhFailure }>('remember')(async (ctx) => {
        if (key.includes('/blockers-now-')) asked.push({ key, maxAge });
        await ctx.sleep(0);
        return answer(key) ?? ctx.fail(new PickError({ message: 'no answer' }));
      }),
    stats: () => ({ hits: 0, calls: 0 }),
  };
}

async function listed(given: Given, options?: DetailsOptions): Promise<Listed> {
  const asked: Asked[] = [];
  const skipped: string[] = [];
  const trace: PickTrace = {
    skip: (_number, reason) => {
      skipped.push(reason);
    },
    conflict: () => undefined,
  };
  const { board: found, worker = LUNA, limit } = given;
  const cache = cacheOf(given, asked);
  const details = trackerDetails('o/r', cache, 'token', found, NO_TRUSTED_LOGINS, options);
  const picks = valueOf(await runOp(choose(found, worker, details, limit, trace)));
  return { picks, asked, skipped };
}

const numbersOf = ({ picks }: Listed): readonly number[] => picks.map((pick) => pick.number);
const statesOf = ({ picks }: Listed): readonly string[] => picks.map((pick) => pick.state);

describe('pick command: the blockers are read again before a line is listed', () => {
  it('[PKCB-01] a new blocker that is no decision takes the line off the list when the kept list is old (valid)', async () => {
    const found = await listed({ board: board([line(1, 'plan', 1)]), live: FEATURE }, PICK_DETAILS);
    expect(numbersOf(found)).toStrictEqual([]);
    expect(found.skipped).toStrictEqual(['Open dependency other than a decision']);
  });

  it('[PKCB-02] a new blocker takes the line off the list when the board count is 0, with its own key and age limit (valid)', async () => {
    const found = await listed({ board: board([line(1, 'plan')]), live: FEATURE }, PICK_DETAILS);
    expect(numbersOf(found)).toStrictEqual([]);
    expect(found.asked).toStrictEqual([{ key: NOW_KEY, maxAge: BOARD_MAX_AGE }]);
  });

  it('[PKCB-03] [regression] an open decision, no blocker and a failed read keep the line (invalid, exceptional)', async () => {
    for (const live of [DECISION, '', undefined]) {
      const found = await listed({ board: board([line(1, 'plan', 1)]), live }, PICK_DETAILS);
      expect(numbersOf(found)).toStrictEqual([1]);
    }
  });

  it('[PKCB-04] [regression] nothing is read again with the option off or absent (invalid)', async () => {
    const off: (DetailsOptions | undefined)[] = [
      undefined,
      {},
      { confirmBlockers: false },
      { rereadLeftBlockers: true },
    ];
    for (const options of off) {
      const found = await listed({ board: board([line(1, 'plan')]), live: FEATURE }, options);
      expect(numbersOf(found)).toStrictEqual([1]);
      expect(found.asked).toStrictEqual([]);
    }
  });

  it('[PKCB-05] only a line that the list has room for is read again (valid)', async () => {
    const lines = board([line(1, 'plan'), line(2, 'plan')]);
    const found = await listed({ board: lines, live: '', limit: 1 }, PICK_DETAILS);
    expect(numbersOf(found)).toStrictEqual([1]);
    expect(found.asked.map(({ key }) => key)).toStrictEqual([NOW_KEY]);
  });

  it('[PKCB-06] the sources of the pick command give the new read, and the sources with no option do not (valid, invalid)', () => {
    expect(trackerSources(PICK_DETAILS).details('o/r').confirmBlockers).toBeTypeOf('function');
    expect(trackerSources().details('o/r').confirmBlockers).toBeUndefined();
  });

  it('[PKCB-07] a stale claim ref on a line beyond the limit causes no read (exceptional)', async () => {
    const lines = board([line(1, 'plan'), line(2, 'plan')], [], ['claim/plan-2']);
    const found = await listed({ board: lines, live: '', limit: 1 }, PICK_DETAILS);
    expect(numbersOf(found)).toStrictEqual([1]);
    expect(found.asked.map(({ key }) => key)).toStrictEqual([NOW_KEY]);
  });

  it('[PKCB-08] a line with the own claim and open categories is read once: a new blocker keeps only the own claim, no blocker and a failed read keep all (valid, exceptional)', async () => {
    const answers: readonly (readonly [string | undefined, readonly string[]])[] = [
      [FEATURE, ['plan-review:facts']],
      ['', CATEGORIES],
      [undefined, CATEGORIES],
    ];
    for (const [live, states] of answers) {
      const found = await listed(
        {
          board: board([line(1, 'plan-review')], [], ['claim/plan-review-facts-1']),
          live,
          comments: claimRow('plan-review:facts'),
        },
        PICK_DETAILS,
      );
      expect(statesOf(found)).toStrictEqual(states);
      expect(found.asked).toStrictEqual([{ key: NOW_KEY, maxAge: BOARD_MAX_AGE }]);
      expect(found.skipped).toStrictEqual([]);
    }
  });

  it('[PKCB-09] [regression] a line with only the own claim is not read again and stays (valid)', async () => {
    for (const stage of ['plan', 'plan-review:facts']) {
      const [state = stage] = stage.split(':');
      const found = await listed(
        {
          board: board([line(1, state)], [], ['claim/plan-1', 'claim/plan-review-facts-1']),
          live: FEATURE,
          comments: claimRow(stage),
          worker: { ...LUNA, states: [stage] },
        },
        PICK_DETAILS,
      );
      expect(found.picks.map(({ hint }) => hint)).toStrictEqual([OWN_HINT]);
      expect(found.asked).toStrictEqual([]);
    }
  });

  it('[PKCB-10] the new read gives an empty list for an empty answer and no value for a failed read (valid, exceptional)', async () => {
    const found = board([line(1, 'plan')]);
    const given: unknown[] = [];
    for (const live of ['', undefined]) {
      const cache = cacheOf({ board: found, live }, []);
      const details = trackerDetails('o/r', cache, 'token', found, NO_TRUSTED_LOGINS, PICK_DETAILS);
      const read = details.confirmBlockers?.(1);
      given.push(read === undefined ? 'no read' : valueOf(await runOp(read)));
    }
    expect(given).toStrictEqual([[], undefined]);
  });

  it('[PKCB-11] an open blocker that is no decision takes the line off the list at any place in the answer (valid)', async () => {
    const closedFirst = blockerRow(944, 'closed');
    const closedSecond = blockerRow(753, 'closed');
    const decision = blockerRow(9, 'open', ['kind:decision']);
    const feature = blockerRow(2227, 'open', ['stage:plan-review', 'priority:P2']);
    const answers: readonly (readonly string[])[] = [
      [closedFirst, closedSecond, feature],
      [decision, feature],
      [feature],
      [feature, closedFirst],
    ];
    const given: (readonly number[])[] = [];
    for (const rows of answers) {
      const lines = board([line(1, 'plan', 1)]);
      const found = await listed({ board: lines, live: rows.join('\n') }, PICK_DETAILS);
      given.push(numbersOf(found));
    }
    expect(given).toStrictEqual([[], [], [], []]);
  });

  it('[PKCB-12] a line that the new read refuses takes no room in the list (valid)', async () => {
    const lines = board([line(1, 'plan'), line(2, 'plan'), line(3, 'plan')]);
    const found = await listed({ board: lines, live: FEATURE, second: '', limit: 1 }, PICK_DETAILS);
    expect(numbersOf(found)).toStrictEqual([2]);
    expect(found.asked.map(({ key }) => key)).toStrictEqual([NOW_KEY, SECOND_NOW_KEY]);
  });
});
