import { describe, expect, it } from '@rstest/core';
import { err, ok, run as runOp } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS, PickError, pickReport } from '../src/index.ts';
import type { Cache, Comment, Details, GhSend, Pick } from '../src/index.ts';
import { loadBoard, trackerDetails } from '../src/tracker.ts';
import {
  board,
  chosen,
  details,
  FUTURE,
  issue,
  LUNA,
  NOW,
  outcomeOf,
  pull,
  resolved,
  said,
} from './support/pick-board.ts';
import { valueOf } from './support/results.ts';

const AUTHOR = { ...LUNA, id: 'worker-4' };
const EARLY = '2026-12-12T16:00:00Z';
const LATE = '2026-12-12T18:00:00Z';
const FIRST = 'PLAN READY round=2 planner=worker-4 model=grok-4.6';
const LAST = 'PLAN READY round=3 planner=worker-3 model=claude-opus-5-5';
const PLAN = board([issue(2811, ['stage:plan-review'])]);
const FRESH_LINE = '#2811 plan-review:facts priority:P2 no-pr example';
const CACHE: Cache = {
  remember: (_key, _age, load) => load(),
  stats: () => ({ hits: 0, calls: 0 }),
};

function row(createdAt: string, body: string): string {
  return JSON.stringify({
    created_at: createdAt,
    body,
    login: 'member',
    author_association: 'MEMBER',
  });
}

function pages(first: string, last: string): string {
  const gap = Array.from({ length: 99 }, () => row(EARLY, 'Ordinary comment'));
  return [row(EARLY, first), ...gap, row(LATE, last)].join('\n');
}

function history(comments: readonly Comment[]): Details {
  return details(new Map([[2811, comments]]));
}

async function fromPages(state: string, first: string, last: string): Promise<readonly Pick[]> {
  const found = board([issue(2811, [`stage:${state}`])], [pull(3100, 2811)]);
  const send: GhSend = (args, options) => {
    const own = args.some((part) => part.includes('/2811/comments?'));
    const all = args.includes('--paginate') && options.pageRows === 100;
    return resolved(own && all ? pages(first, last) : '');
  };
  const from = trackerDetails('o/r', CACHE, { send }, found, NO_TRUSTED_LOGINS);
  return chosen(found, AUTHOR, { ...details(), comments: from.comments });
}

async function failedSide(
  item: number,
  goodHistory = '',
  refresh = false,
): Promise<{ readonly picks: readonly Pick[]; readonly selectedReads: number }> {
  const found = board(PLAN.issues, [pull(3100, 2811)], refresh ? ['claim/plan-review-2811'] : []);
  let selectedReads = 0;
  const expiredClaim = row(
    '2026-12-12T17:00:00Z',
    `CLAIM stage=plan-review worker=${LUNA.id} lease-until=2026-12-12T17:30:00Z`,
  );
  const send: GhSend = (args) => async () => {
    const selected = args.some((part) => part.includes(`/${String(item)}/comments?`));
    if (!selected) return Promise.resolve(ok(goodHistory));
    selectedReads += 1;
    if (refresh && selectedReads === 1) return Promise.resolve(ok(expiredClaim));
    return Promise.resolve(err(new PickError({ message: 'unreadable' })));
  };
  const from = trackerDetails('o/r', CACHE, { send }, found, NO_TRUSTED_LOGINS);
  return {
    picks: await chosen(found, LUNA, { ...details(), comments: from.comments }),
    selectedReads,
  };
}

describe('review history', () => {
  it('[PHR-01] skips the earlier planner across pages and categories (invalid)', async () => {
    expect(await fromPages('plan-review', FIRST, LAST)).toStrictEqual([]);
  });

  it('[PHR-02] skips the earlier test writer across pages (invalid)', async () => {
    const first = 'RED READY round=2 worker=worker-4 model=grok-4.6 sha=a';
    const last = 'RED READY round=3 worker=worker-3 model=claude-opus-5-5 sha=b';
    expect(await fromPages('red-review', first, last)).toStrictEqual([]);
  });

  it('[PHR-03] skips the earlier code writer across heads and pages (invalid)', async () => {
    const first = 'GREEN READY round=2 worker=worker-4 model=grok-4.6 sha=a';
    const last = 'GREEN READY round=3 worker=worker-3 model=claude-opus-5-5 sha=b';
    expect(await fromPages('code-review', first, last)).toStrictEqual([]);
  });

  it('[PHR-04] prints the current review label even with a warm plan row (valid)', async () => {
    const cache: Cache = {
      ...CACHE,
      remember: (key, age, _load, fresh) => {
        if (!key.endsWith('/board-issues')) return resolved('');
        const labels = [fresh === true || age === 0 ? 'stage:plan-review' : 'stage:plan'];
        return resolved(JSON.stringify({ number: 2811, labels, title: 'example' }));
      },
    };
    const args = ['--worker', LUNA.id, '--model', LUNA.model, '--limit', '1'];
    const output = await outcomeOf(args, {
      board: (repo, fresh) => loadBoard(repo, NOW, cache, 'unused', NO_TRUSTED_LOGINS, fresh),
      details: () => history([said(EARLY, FIRST), said(LATE, LAST)]),
    });
    expect(output.lines).toStrictEqual([FRESH_LINE]);
  });

  it('[PHR-05] removes the contributor before the line limit despite a waiver @DL-538 (invalid)', async () => {
    const found = board([...PLAN.issues, issue(2812, ['stage:plan'])]);
    const old = FIRST.replace('worker-4', 'org/host/worker-4');
    const from = history([said(LATE, LAST), said(EARLY, old)]);
    const picked = await chosen(found, { ...AUTHOR, sameVendorAllowed: true }, from, 1);
    expect(picked.map((line) => line.number)).toStrictEqual([2812]);
  });

  it('[PHR-06] an own claim cannot restore a contributor review (invalid)', async () => {
    const claim = `CLAIM stage=plan-review worker=worker-4 lease-until=${FUTURE}`;
    const from = history([
      said(EARLY, FIRST),
      said(LATE, LAST),
      said('2026-12-12T19:58:00Z', claim),
    ]);
    expect(await chosen(PLAN, AUTHOR, from)).toStrictEqual([]);
  });

  it('[PHR-07] the report retains only the independent worker in the pool (valid)', async () => {
    const from = history([said(EARLY, FIRST), said(LATE, LAST)]);
    const report = pickReport(PLAN, { details: from, workers: [AUTHOR, LUNA] });
    expect(valueOf(await runOp(report))[0]?.eligible).toStrictEqual([LUNA.id]);
  });

  it('[PHR-08] attributes VERIFIED to the preceding plan claimant (invalid)', async () => {
    const firstClaim = said(EARLY, 'CLAIM stage=plan worker=worker-9 model=gpt-6-luna');
    const lastClaim = said(
      '2026-12-12T16:30:00Z',
      'CLAIM stage=plan worker=worker-4 model=gpt-6-luna',
    );
    const checked = said('2026-12-12T17:00:00Z', 'VERIFIED sha=a files=1 command="x" findings=0');
    const from = history([firstClaim, lastClaim, checked, said(LATE, LAST)]);
    expect(await chosen(PLAN, AUTHOR, from)).toStrictEqual([]);
  });

  it('[PHR-09] counts an accepted dispute as test authorship (invalid)', async () => {
    const first = 'DISPUTE ACCEPTED round=2 worker=worker-4 model=gpt-6-luna sha=a';
    const last = 'RED READY round=3 worker=worker-3 model=claude-opus-5-5 sha=b';
    expect(await fromPages('red-review', first, last)).toStrictEqual([]);
  });

  it('[PHR-10] a failed issue read cannot clear a reviewer (exceptional)', async () => {
    const partial = await failedSide(2811, FIRST);
    const refreshed = await failedSide(2811, '', true);
    expect([partial.picks, refreshed.picks, refreshed.selectedReads]).toStrictEqual([[], [], 2]);
  });

  it('[PHR-11] a failed linked pull read cannot clear a reviewer (exceptional)', async () => {
    const partial = await failedSide(3100, FIRST);
    const refreshed = await failedSide(3100, '', true);
    expect([partial.picks, refreshed.picks, refreshed.selectedReads]).toStrictEqual([[], [], 2]);
  });

  it('[PHR-12][regression] only the latest vendor matters for a non-author (valid)', async () => {
    const earlier = FIRST.replace('grok-4.6', LUNA.model);
    const from = history([said(EARLY, earlier), said(LATE, LAST)]);
    expect((await chosen(PLAN, LUNA, from, 1))[0]?.state).toBe('plan-review:facts');
  });

  it('[PHR-13][regression] near misses leave the review open (valid)', async () => {
    const misses = [
      said(EARLY, FIRST, false),
      said(EARLY, FIRST.replace('worker-4', 'worker-40')),
      said(EARLY, 'RED READY round=2 worker=worker-4 model=gpt-6-luna'),
      said(EARLY, 'DISPUTE ACCEPTED round=2 worker=worker-4'),
      said(EARLY, `Quoted below\r\n${FIRST}`),
      said(EARLY, 'CLAIM stage=plan worker=worker-4'),
    ];
    for (const earlier of misses) {
      const from = history([earlier, said(LATE, LAST)]);
      expect((await chosen(PLAN, AUTHOR, from, 1))[0]?.state).toBe('plan-review:facts');
    }
  });

  it('[PHR-14][regression] a successful empty history stays distinct from a failed read (valid)', async () => {
    expect((await failedSide(9999)).picks[0]?.state).toBe('plan-review:facts');
  });
});
