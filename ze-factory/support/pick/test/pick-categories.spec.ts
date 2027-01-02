import { describe, expect, it } from '@rstest/core';
import {
  claimRef,
  EXIT_USAGE,
  lineOf,
  OWN_HINT,
  STALE_HINT,
  UNMOVED_HINT,
  USAGE,
} from '../src/index.ts';
import type { Comment, Pick, Sources, Worker } from '../src/index.ts';
import { run as runOp } from '@better-effect/kernel';
import { chooseWhole } from '../src/index.ts';
import { wholePicks } from '../src/model.ts';
import { valueOf } from './support/results.ts';
import { everyApproved, openCategories, validStage } from '../src/categories.ts';
import { markersOf } from '../src/pick-markers.ts';
import {
  board,
  chosen,
  details,
  FUTURE,
  issue,
  LUNA,
  PAST,
  pull,
  outcomeOf,
  resolved,
  said,
  verdict,
} from './support/pick-board.ts';

const PLAN_CATEGORIES = [
  'plan-review:facts',
  'plan-review:criteria',
  'plan-review:standards',
  'plan-review:design',
];
const CODE_CATEGORIES = [
  'code-review:mechanics',
  'code-review:tests',
  'code-review:bugs',
  'code-review:standards',
];
const PLAN_READY = 'PLAN READY round=1 planner=worker-11 model=claude-opus-5-5';
const PLAN_READY_2 = 'PLAN READY round=2 planner=worker-11 model=claude-opus-5-5';
const GREEN_READY = 'GREEN READY round=1 worker=worker-4 model=claude-opus-5-5 sha=abc';
const T1 = '2026-12-12T18:00:00Z';
const T2 = '2026-12-12T18:30:00Z';
const T3 = '2026-12-12T19:00:00Z';
const T4 = '2026-12-12T19:30:00Z';
const T5 = '2026-12-12T19:50:00Z';
const CLAUDE: Worker = { ...LUNA, id: 'worker-3', model: 'claude-sonnet-5-5', vendor: 'Anthropic' };
const ARGS = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];

const stagesOf = (picked: readonly { state: string }[]): readonly string[] =>
  picked.map((item) => item.state);

function planBoard(
  comments: readonly Comment[],
  refs: readonly string[] = [],
): { picked: (worker?: Worker) => Promise<readonly Pick[]> } {
  const issues = [issue(7, ['stage:plan-review'])];
  return {
    picked: async (worker = LUNA) =>
      await chosen(board(issues, [], refs), worker, details(new Map([[7, comments]]))),
  };
}

async function codePicks(
  comments: readonly Comment[],
  worker: Worker = LUNA,
): Promise<readonly Pick[]> {
  const issues = [issue(8, ['stage:code-review'])];
  return await chosen(board(issues, [pull(80, 8)]), worker, details(new Map([[8, comments]])));
}

function by(comment: Comment, reviewer?: string): Comment {
  const named = reviewer === undefined ? '' : `reviewer=${reviewer} `;
  return { ...comment, body: comment.body.replace('reviewer=worker-9 ', named) };
}

function approvals(createdAt: string, categories: readonly string[]): readonly Comment[] {
  return categories.map((category) => verdict(createdAt, 'APPROVED', `plan-review:${category}`));
}

function claim(createdAt: string, stage: string, lease: string): Comment {
  return said(
    createdAt,
    `CLAIM stage=${stage} worker=worker-5 model=gpt-6-luna lease-until=${lease}`,
  );
}

describe('pick categories: unit tests generated from this BDD description: Given an item in plan review or code review, When the pick lists the item, Then it gives one line for each open category of the review, in a fixed order, each with its own claim ref; a category with a verdict of this round is closed, a new ready marker opens the categories that did not approve, a full approval followed by a new ready marker or a merge withdrawal opens them all, a whole-state verdict counts for every category, a whole-state claim holds the whole item, and a wrong category token is refused with the usage line', () => {
  it('[PKC-01] an item in plan review prints one line for each of its four categories, in their fixed order (valid)', async () => {
    const sources: Sources = {
      board: () => resolved(board([issue(7, ['stage:plan-review'])])),
      details: () => details(new Map([[7, [said(T1, PLAN_READY)]]])),
    };
    const outcome = await outcomeOf(ARGS, sources);
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toStrictEqual(
      PLAN_CATEGORIES.map((stage) => `#7 ${stage} priority:P2 no-pr issue 7`),
    );
  });

  it('[PKC-02] an item in code review with a ready PR gives its four categories, each with the PR (valid)', async () => {
    const picked = await codePicks([said(T1, GREEN_READY)]);
    expect(stagesOf(picked)).toStrictEqual(CODE_CATEGORIES);
    expect(picked.map((item) => item.pull)).toStrictEqual([80, 80, 80, 80]);
  });

  it('[PKC-03] a category with an approving verdict after the ready marker is not listed (valid)', async () => {
    const comments = [said(T1, PLAN_READY), ...approvals(T2, ['facts', 'criteria'])];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES.slice(2));
  });

  it('[PKC-04] a category whose verdict after the ready marker asks for changes is not listed (valid)', async () => {
    const comments = [said(T1, PLAN_READY), verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts')];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES.slice(1));
  });

  it('[PKC-05] a new ready marker opens only the category that asked for changes (valid)', async () => {
    const comments = [
      said(T1, PLAN_READY),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts'),
      ...approvals(T2, ['criteria', 'standards', 'design']),
      said(T3, PLAN_READY_2),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(['plan-review:facts']);
  });

  it('[PKC-06] a new ready marker after four approvals opens every category again (valid)', async () => {
    const comments = [
      said(T1, PLAN_READY),
      ...approvals(T2, ['facts', 'criteria', 'standards', 'design']),
      said(T3, PLAN_READY_2),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-07] a live category claim hides that category from other workers and is the first line of its holder (valid)', async () => {
    const comments = [said(T1, PLAN_READY), claim(T5, 'plan-review:facts', FUTURE)];
    const items = planBoard(comments, ['claim/plan-review-facts-7']);
    expect(stagesOf(await items.picked())).toStrictEqual(PLAN_CATEGORIES.slice(1));
    const own = await items.picked({ ...LUNA, id: 'worker-5' });
    expect(own.map(lineOf)[0]).toBe(`#7 plan-review:facts priority:P2 no-pr issue 7 (${OWN_HINT})`);
    expect(stagesOf(own)).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-08] a category with an expired or a released claim is listed with the hint to delete its ref (exceptional)', async () => {
    const released = said(T3, 'RELEASED stage=plan-review:facts worker=worker-5 reason=handoff');
    const expired = planBoard(
      [said(T1, PLAN_READY), claim(T2, 'plan-review:facts', PAST)],
      ['claim/plan-review-facts-7'],
    );
    const freed = planBoard(
      [said(T1, PLAN_READY), claim(T2, 'plan-review:facts', FUTURE), released],
      ['claim/plan-review-facts-7'],
    );
    const line = `#7 plan-review:facts priority:P2 no-pr issue 7 (${STALE_HINT})`;
    expect((await expired.picked()).map(lineOf)).toContain(line);
    expect((await freed.picked()).map(lineOf)).toContain(line);
  });

  it('[PKC-09] a worker of the vendor of the planner gets no category, and a worker of another vendor gets all four (invalid, valid)', async () => {
    const items = planBoard([said(T1, PLAN_READY)]);
    expect(stagesOf(await items.picked(CLAUDE))).toStrictEqual([]);
    expect(stagesOf(await items.picked())).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-10] a category token in --states lists only that category, and a worker with that token only takes no other one (valid)', async () => {
    const sources: Sources = {
      board: () =>
        resolved(board([issue(7, ['stage:plan-review']), issue(8, ['stage:plan-review'])])),
      details: () => details(new Map([[7, [said(T1, PLAN_READY)]]])),
    };
    const outcome = await outcomeOf([...ARGS, '--states', 'plan-review:facts'], sources);
    expect(outcome.lines).toStrictEqual([
      '#7 plan-review:facts priority:P2 no-pr issue 7',
      '#8 plan-review:facts priority:P2 no-pr issue 8',
    ]);
    const closed = [said(T1, PLAN_READY), ...approvals(T2, ['facts'])];
    const narrow = { ...LUNA, states: ['plan-review:facts'] };
    expect(await planBoard(closed).picked(narrow)).toStrictEqual([]);
  });

  it('[PKC-11] a category that its state does not have is refused with the usage line (invalid)', async () => {
    const sources: Sources = { board: () => resolved(board([])), details: () => details() };
    for (const states of ['plan-review:bogus', 'red-review:facts', 'plan-review:facts:more']) {
      const outcome = await outcomeOf([...ARGS, '--states', states], sources);
      expect(outcome).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
    }
    expect(validStage('code-review:bugs')).toBe(true);
    expect(validStage('plan-review')).toBe(true);
  });

  it('[PKC-12] a whole-state verdict counts for every category: an approval gives one whole line with the hint that the label did not move, and a request for changes gives no line (valid, invalid)', async () => {
    const approved = [said(T1, PLAN_READY), said(T2, 'VERDICT: APPROVED\nROUND: 1')];
    expect((await planBoard(approved).picked()).map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${UNMOVED_HINT})`,
    ]);
    const changes = [said(T1, PLAN_READY), said(T2, 'VERDICT: CHANGES_REQUESTED\nROUND: 1')];
    expect(await planBoard(changes).picked()).toStrictEqual([]);
  });

  it('[PKC-13] a live whole-state claim of another worker hides every category, and the same claim of the worker is one whole line (valid, invalid)', async () => {
    const items = planBoard(
      [said(T1, PLAN_READY), claim(T5, 'plan-review', FUTURE)],
      ['claim/plan-review-7'],
    );
    expect(await items.picked()).toStrictEqual([]);
    expect((await items.picked({ ...LUNA, id: 'worker-5' })).map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${OWN_HINT})`,
    ]);
  });

  it('[PKC-14] a whole-state claim ref with no live claim gives one whole line with the hint to delete the ref (exceptional)', async () => {
    const items = planBoard([said(T1, PLAN_READY)], ['claim/plan-review-7']);
    expect((await items.picked()).map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${STALE_HINT})`,
    ]);
  });

  it('[PKC-15] the claim ref of a stage token has a dash for the colon, and the ref of a whole state keeps its name (valid)', () => {
    expect(claimRef('plan-review:facts', 7)).toBe('claim/plan-review-facts-7');
    expect(claimRef('code-review:mechanics', 12)).toBe('claim/code-review-mechanics-12');
    expect(claimRef('plan', 7)).toBe('claim/plan-7');
  });

  it('[PKC-16] a merge withdrawal after four approvals opens every code review category, and one verdict after it closes only its category (valid)', async () => {
    const approved = [
      said(T1, GREEN_READY),
      ...CODE_CATEGORIES.map((stage) => verdict(T2, 'APPROVED', stage)),
      said(T3, 'MERGE WITHDRAWN: a new commit on the head'),
    ];
    expect(stagesOf(await codePicks(approved))).toStrictEqual(CODE_CATEGORIES);
    const one = [...approved, verdict(T4, 'CHANGES_REQUESTED', 'code-review:mechanics')];
    expect(stagesOf(await codePicks(one))).toStrictEqual(CODE_CATEGORIES.slice(1));
  });

  it('[PKC-17] a new plan after four approvals and one facts verdict keeps the other three categories open (valid)', async () => {
    const comments = [
      said(T1, PLAN_READY),
      ...approvals(T2, ['facts', 'criteria', 'standards', 'design']),
      said(T3, PLAN_READY_2),
      verdict(T4, 'CHANGES_REQUESTED', 'plan-review:facts'),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES.slice(1));
  });

  it('[PKC-18] every category line of a conflicted review comes before the lines of the next item (valid)', async () => {
    const issues = [issue(8, ['stage:code-review']), issue(9, ['stage:plan-review'])];
    const comments = new Map([
      [8, [said(T1, GREEN_READY)]],
      [9, [said(T1, PLAN_READY)]],
    ]);
    const found = { ...details(comments), conflicted: () => resolved(true) };
    const picked = await chosen(board(issues, [pull(80, 8)]), LUNA, found);
    expect(stagesOf(picked)).toStrictEqual([...CODE_CATEGORIES, 'plan-review:facts']);
  });

  it('[PKC-19] four approving category verdicts give one whole line with the hint that the label did not move, and a round that ends with one request for changes gives no line (valid, invalid)', async () => {
    const all = [
      said(T1, PLAN_READY),
      ...approvals(T2, ['facts', 'criteria', 'standards', 'design']),
    ];
    expect((await planBoard(all).picked()).map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${UNMOVED_HINT})`,
    ]);
    const mixed = [
      said(T1, PLAN_READY),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts'),
      ...approvals(T3, ['criteria', 'standards', 'design']),
    ];
    expect(await planBoard(mixed).picked()).toStrictEqual([]);
  });

  it('[PKC-20] a waived category verdict closes its category only for a worker of a waiver run, and an untrusted verdict closes nothing (exceptional, invalid)', async () => {
    const waived = verdict(T2, 'APPROVED', 'plan-review:facts', 'independence=waived');
    const comments = [said(T1, PLAN_READY), waived];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES);
    const waiver = { ...LUNA, sameVendorAllowed: true };
    expect(stagesOf(await planBoard(comments).picked(waiver))).toStrictEqual(
      PLAN_CATEGORIES.slice(1),
    );
    const forged = { ...verdict(T2, 'APPROVED', 'plan-review:facts'), trusted: false };
    expect(stagesOf(await planBoard([said(T1, PLAN_READY), forged]).picked())).toStrictEqual(
      PLAN_CATEGORIES,
    );
  });

  it('[PKC-21] with no worker every open category is listed and a live category claim is left out; a state with no categories has none (valid, exceptional)', async () => {
    const issues = [issue(7, ['stage:plan-review'])];
    const comments = [said(T1, PLAN_READY), claim(T5, 'plan-review:design', FUTURE)];
    const found = details(new Map([[7, comments]]));
    const picked = await chosen(
      board(issues, [], ['claim/plan-review-design-7']),
      undefined,
      found,
    );
    expect(stagesOf(picked)).toStrictEqual(PLAN_CATEGORIES.slice(0, 3));
    expect(openCategories('red-review', [])).toStrictEqual([]);
    expect(everyApproved('red-review', [])).toBe(false);
  });

  it('[PKC-23] the whole picks of category picks are one pick of the whole state for each item, in the same order, and a pick of a whole state stays (valid, exceptional)', async () => {
    const issues = [issue(7, ['stage:plan-review']), issue(9, ['stage:plan'])];
    const found = details(new Map([[7, [said(T1, PLAN_READY)]]]));
    const picked = wholePicks(await chosen(board(issues), LUNA, found, 10));
    expect(picked.map((item) => [item.number, item.state])).toStrictEqual([
      [7, 'plan-review'],
      [9, 'plan'],
    ]);
    expect(wholePicks([])).toStrictEqual([]);
  });

  it('[PKC-25] a VERIFIED marker after a request for changes opens the plan review again, and a verdict after it decides again (valid, invalid)', async () => {
    const asked = [said(T1, PLAN_READY), verdict(T2, 'CHANGES_REQUESTED', 'plan-review')];
    const verified = said(T3, 'VERIFIED sha=9ca58403 files=28 command="pnpm check" findings=0');
    expect(stagesOf(await planBoard([...asked, verified]).picked())).toStrictEqual(PLAN_CATEGORIES);
    const again = verdict(T4, 'CHANGES_REQUESTED', 'plan-review');
    expect(await planBoard([...asked, verified, again]).picked()).toStrictEqual([]);
    const done = verdict(T4, 'APPROVED', 'plan-review');
    expect((await planBoard([...asked, verified, done]).picked()).map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${UNMOVED_HINT})`,
    ]);
    for (const near of ['VERIFIED: it works', 'VERIFIED on main', 'VERIFIEDsha=9ca58403']) {
      expect(await planBoard([...asked, said(T3, near)]).picked()).toStrictEqual([]);
    }
    const untrusted = said(T3, verified.body, false);
    expect(await planBoard([...asked, untrusted]).picked()).toStrictEqual([]);
  });

  it('[PKC-26] a verdict with no stage after a VERIFIED marker is a verdict of plan review (valid)', () => {
    const markers = markersOf([
      said(T1, GREEN_READY),
      said(T2, 'VERIFIED sha=9ca58403 files=1 command="x" findings=0'),
      said(T3, 'VERDICT: APPROVED'),
    ]);
    expect(markers.map((marker) => [marker.word, marker.stage])).toStrictEqual([
      ['GREEN READY', undefined],
      ['PLAN READY', undefined],
      ['VERDICT', 'plan-review'],
    ]);
  });

  it('[PKC-3423-1] from round three a worker that reviewed one plan category gets no other category, and a new worker gets the open ones (valid, invalid)', async () => {
    const items = planBoard([
      said(T1, PLAN_READY),
      by(verdict(T2, 'APPROVED', 'plan-review:facts'), 'worker-1'),
      by(verdict(T2, 'APPROVED', 'plan-review:criteria'), 'worker-2'),
    ]);
    expect(stagesOf(await items.picked({ ...LUNA, id: 'worker-3' }))).toStrictEqual(
      PLAN_CATEGORIES.slice(2),
    );
    expect(await items.picked()).toStrictEqual([]);
  });

  it('[PKC-3423-2] a request for changes in one code category before a new handoff counts for the late round of every code category (valid, invalid)', async () => {
    const comments = [
      said(T1, GREEN_READY),
      by(verdict(T2, 'CHANGES_REQUESTED', 'code-review:bugs'), 'worker-1'),
      said(T3, 'GREEN READY round=2 worker=worker-4 model=claude-opus-5-5 sha=def'),
      by(verdict(T4, 'APPROVED', 'code-review:tests'), 'worker-2'),
    ];
    expect(stagesOf(await codePicks(comments, { ...LUNA, id: 'worker-3' }))).toStrictEqual([
      'code-review:mechanics',
      'code-review:bugs',
      'code-review:standards',
    ]);
    expect(await codePicks(comments)).toStrictEqual([]);
  });

  it('[PKC-3423-3] [regression] one verdict of the plan review leaves its other categories to the same worker, also with a code review verdict or an expired claim (valid)', async () => {
    const first = [
      said(T1, PLAN_READY),
      by(verdict(T2, 'APPROVED', 'plan-review:facts'), 'worker-1'),
    ];
    for (const comments of [
      first,
      [...first, verdict(T3, 'APPROVED', 'code-review:bugs')],
      [...first, claim(T2, 'plan-review:criteria', PAST)],
    ]) {
      expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES.slice(1));
    }
  });

  it('[PKC-3423-4] a whole plan verdict of an earlier handoff and one category verdict of the worker give it no category (invalid, valid)', async () => {
    const items = planBoard([
      said(T1, PLAN_READY),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review'),
      said(T3, PLAN_READY_2),
      by(verdict(T4, 'APPROVED', 'plan-review:facts'), 'worker-1'),
    ]);
    expect(stagesOf(await items.picked({ ...LUNA, id: 'worker-3' }))).toStrictEqual(
      PLAN_CATEGORIES.slice(1),
    );
    expect(await items.picked()).toStrictEqual([]);
  });

  it('[PKC-3423-5] a waived category verdict counts for the late round only in a waiver run (valid, invalid)', async () => {
    const items = planBoard([
      said(T1, PLAN_READY),
      by(verdict(T2, 'APPROVED', 'plan-review:facts'), 'worker-1'),
      by(verdict(T2, 'APPROVED', 'plan-review:criteria', 'independence=waived'), 'worker-2'),
    ]);
    expect(stagesOf(await items.picked())).toStrictEqual(PLAN_CATEGORIES.slice(1));
    expect(await items.picked({ ...LUNA, sameVendorAllowed: true })).toStrictEqual([]);
  });

  it('[PKC-3423-6] an expired claim is no verdict, and it names the reviewer of a later verdict of its category that has none (valid, exceptional)', async () => {
    const claimed = [
      said(T1, PLAN_READY),
      claim(T2, 'plan-review:facts', PAST),
      ...approvals(T2, ['criteria', 'design']),
    ];
    const worker = { ...LUNA, id: 'worker-5' };
    expect(stagesOf(await planBoard(claimed).picked(worker))).toStrictEqual([
      'plan-review:facts',
      'plan-review:standards',
    ]);
    const unsigned = by(verdict(T4, 'APPROVED', 'plan-review:facts'));
    expect(await planBoard([...claimed, unsigned]).picked(worker)).toStrictEqual([]);
  });

  it('[PKC-24] the whole choice gives one line of the whole state for an item with open categories, inside the limit, and no line when every category of the round has its verdict (valid, invalid)', async () => {
    const issues = [7, 8, 9].map((number) => issue(number, ['stage:plan-review']));
    const done = [said(T1, PLAN_READY), verdict(T2, 'CHANGES_REQUESTED', 'plan-review')];
    const found = details(
      new Map([
        [7, [said(T1, PLAN_READY), ...approvals(T2, ['facts'])]],
        [8, done],
        [9, [said(T1, PLAN_READY)]],
      ]),
    );
    const picked = valueOf(await runOp(chooseWhole(board(issues), LUNA, found, 2)));
    expect(picked.map((item) => [item.number, item.state, item.hint])).toStrictEqual([
      [7, 'plan-review', ''],
      [9, 'plan-review', ''],
    ]);
  });

  it('[PKC-22] the markers come in time order, a verdict with no stage takes the stage of the author marker before it, and a comment that is no marker is left out (valid, exceptional)', () => {
    const markers = markersOf([
      said(T3, 'VERDICT: APPROVED'),
      said(T2, 'thanks'),
      said(T1, PLAN_READY),
      said(T4, 'VERDICT: APPROVED\n\n\nstage=plan-review:design'),
      said('2026-12-12T17:00:00Z', 'VERDICT: APPROVED'),
    ]);
    expect(markers.map((marker) => [marker.word, marker.stage])).toStrictEqual([
      ['VERDICT', undefined],
      ['PLAN READY', undefined],
      ['VERDICT', 'plan-review'],
      ['VERDICT', 'plan-review:design'],
    ]);
  });
});
