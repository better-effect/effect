import { describe, expect, it } from '@rstest/core';
import { claimRef, EXIT_USAGE, lineOf, OWN_HINT, STALE_HINT, USAGE } from '../pick/src/index.ts';
import type { Comment, Pick, Sources, Worker } from '../pick/src/index.ts';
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
const GREEN_READY = 'GREEN READY round=1 worker=worker-4 model=claude-opus-5-5 sha=abc';
const T1 = '2026-12-12T18:00:00Z';
const T2 = '2026-12-12T18:30:00Z';
const T3 = '2026-12-12T19:00:00Z';

const stagesOf = (picked: readonly { state: string }[]): readonly string[] =>
  picked.map((item) => item.state);

function planBoard(
  comments: readonly Comment[],
  refs: readonly string[] = [],
  number = 7,
): { picked: (worker?: Worker) => Promise<readonly Pick[]> } {
  const issues = [issue(number, ['stage:plan-review'])];
  return {
    picked: async (worker = LUNA) =>
      await chosen(board(issues, [], refs), worker, details(new Map([[number, comments]]))),
  };
}

function approvals(createdAt: string, categories: readonly string[]): readonly Comment[] {
  return categories.map((category) => verdict(createdAt, 'APPROVED', `plan-review:${category}`));
}

const CLAUDE: Worker = { ...LUNA, id: 'worker-3', model: 'claude-sonnet-5-5', vendor: 'Anthropic' };

describe('pick categories', () => {
  it('[PKC-01] prints the four plan review categories of an item, in their fixed order, as one line each', async () => {
    const sources: Sources = {
      board: () => resolved(board([issue(7, ['stage:plan-review'])])),
      details: () => details(new Map([[7, [said(T1, PLAN_READY)]]])),
    };
    const outcome = await outcomeOf(['--worker', 'worker-1', '--model', 'gpt-6-luna'], sources);
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toStrictEqual(
      PLAN_CATEGORIES.map((stage) => `#7 ${stage} priority:P2 no-pr issue 7`),
    );
  });

  it('[PKC-02] prints the four code review categories of an item with a ready PR, in their fixed order', async () => {
    const issues = [issue(8, ['stage:code-review'])];
    const picked = await chosen(
      board(issues, [pull(80, 8)]),
      LUNA,
      details(new Map([[8, [said(T1, GREEN_READY)]]])),
    );
    expect(stagesOf(picked)).toStrictEqual(CODE_CATEGORIES);
    expect(picked.map((item) => item.pull)).toStrictEqual([80, 80, 80, 80]);
  });

  it('[PKC-03] hides a category that has an approving verdict after the ready marker', async () => {
    const comments = [said(T1, PLAN_READY), ...approvals(T2, ['facts', 'criteria'])];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual([
      'plan-review:standards',
      'plan-review:design',
    ]);
  });

  it('[PKC-04] hides a category whose verdict after the ready marker requests changes', async () => {
    const comments = [said(T1, PLAN_READY), verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts')];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual([
      'plan-review:criteria',
      'plan-review:standards',
      'plan-review:design',
    ]);
  });

  it('[PKC-05] opens only the category that requested changes when a new round of the plan is ready', async () => {
    const comments = [
      said(T1, PLAN_READY),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts'),
      ...approvals(T2, ['criteria', 'standards', 'design']),
      said(T3, 'PLAN READY round=2 planner=worker-11 model=claude-opus-5-5'),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(['plan-review:facts']);
  });

  it('[PKC-06] opens every category again when a new plan is ready after four approvals', async () => {
    const comments = [
      said(T1, PLAN_READY),
      ...approvals(T2, ['facts', 'criteria', 'standards', 'design']),
      said(T3, 'PLAN READY round=2 planner=worker-11 model=claude-opus-5-5'),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-07] keeps a live category claim away from other workers and lists it first for its holder', async () => {
    const holder: Worker = { ...LUNA, id: 'worker-5', model: 'gpt-6-luna' };
    const comments = [
      said(T1, PLAN_READY),
      said(
        '2026-12-12T19:50:00Z',
        `CLAIM stage=plan-review:facts worker=worker-5 model=gpt-6-luna lease-until=${FUTURE}`,
      ),
    ];
    const items = planBoard(comments, ['claim/plan-review-facts-7']);
    expect(stagesOf(await items.picked())).toStrictEqual([
      'plan-review:criteria',
      'plan-review:standards',
      'plan-review:design',
    ]);
    const own = await items.picked(holder);
    expect(own.map(lineOf)[0]).toBe(`#7 plan-review:facts priority:P2 no-pr issue 7 (${OWN_HINT})`);
    expect(stagesOf(own)).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-08] offers a category with an expired or released claim, with the hint to delete its ref', async () => {
    const issues = [issue(7, ['stage:plan-review']), issue(8, ['stage:plan-review'])];
    const expired = `CLAIM stage=plan-review:facts worker=worker-5 model=gpt-6-luna lease-until=${PAST}`;
    const live = `CLAIM stage=plan-review:facts worker=worker-5 model=gpt-6-luna lease-until=${FUTURE}`;
    const comments = new Map([
      [7, [said(T1, PLAN_READY), said(T2, expired)]],
      [
        8,
        [
          said(T1, PLAN_READY),
          said(T2, live),
          said(
            T3,
            'RELEASED stage=plan-review:facts worker=worker-5 lease-until=none reason=handoff',
          ),
        ],
      ],
    ]);
    const refs = ['claim/plan-review-facts-7', 'claim/plan-review-facts-8'];
    const lines = (await chosen(board(issues, [], refs), LUNA, details(comments))).map(lineOf);
    expect(lines).toContain(`#7 plan-review:facts priority:P2 no-pr issue 7 (${STALE_HINT})`);
    expect(lines).toContain(`#8 plan-review:facts priority:P2 no-pr issue 8 (${STALE_HINT})`);
  });

  it('[PKC-09] lists the categories of a plan to a worker of another vendor than the planner only', async () => {
    const comments = [said(T1, PLAN_READY)];
    const items = planBoard(comments);
    expect(stagesOf(await items.picked(CLAUDE))).toStrictEqual([]);
    expect(stagesOf(await items.picked())).toStrictEqual(PLAN_CATEGORIES);
  });

  it('[PKC-10] takes only the listed category when --states names a category', async () => {
    const sources: Sources = {
      board: () =>
        resolved(board([issue(7, ['stage:plan-review']), issue(8, ['stage:plan-review'])])),
      details: () => details(new Map([[7, [said(T1, PLAN_READY)]]])),
    };
    const outcome = await outcomeOf(
      ['--worker', 'worker-1', '--model', 'gpt-6-luna', '--states', 'plan-review:facts'],
      sources,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.lines).toStrictEqual([
      '#7 plan-review:facts priority:P2 no-pr issue 7',
      '#8 plan-review:facts priority:P2 no-pr issue 8',
    ]);
  });

  it('[PKC-11] [regression] rejects a category that its state does not have, with the usage line', async () => {
    const sources: Sources = {
      board: () => resolved(board([])),
      details: () => details(),
    };
    for (const states of ['plan-review:bogus', 'red-review:facts']) {
      const outcome = await outcomeOf(
        ['--worker', 'worker-1', '--model', 'gpt-6-luna', '--states', states],
        sources,
      );
      expect(outcome).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
    }
  });

  it('[PKC-12] [regression] treats a whole-state verdict as a verdict of every category, and a whole-state claim as a claim of the item', async () => {
    const plain = [said(T1, PLAN_READY), said(T2, 'VERDICT: APPROVED\nROUND: 1')];
    expect(stagesOf(await planBoard(plain).picked())).toStrictEqual([]);

    const claimed = [
      said(T1, PLAN_READY),
      said(
        '2026-12-12T19:50:00Z',
        `CLAIM stage=plan-review worker=worker-5 model=gpt-6-luna lease-until=${FUTURE}`,
      ),
    ];
    const items = planBoard(claimed, ['claim/plan-review-7']);
    expect(stagesOf(await items.picked())).toStrictEqual([]);
    const own = await items.picked({ ...LUNA, id: 'worker-5' });
    expect(own.map(lineOf)).toStrictEqual([
      `#7 plan-review priority:P2 no-pr issue 7 (${OWN_HINT})`,
    ]);
  });

  it('[PKC-13] names the claim ref of a stage token with a dash, and keeps the name of a whole state', () => {
    expect(claimRef('plan-review:facts', 7)).toBe('claim/plan-review-facts-7');
    expect(claimRef('code-review:mechanics', 12)).toBe('claim/code-review-mechanics-12');
    expect(claimRef('plan', 7)).toBe('claim/plan-7');
  });

  it('[PKC-14] reopens all code review categories after a merge withdrawal', async () => {
    const comments = [
      said(T1, GREEN_READY),
      ...CODE_CATEGORIES.map((stage) => verdict(T2, 'APPROVED', stage)),
      said(T3, 'MERGE WITHDRAWN: a new commit on the head'),
    ];
    const picked = await chosen(
      board([issue(8, ['stage:code-review'])], [pull(80, 8)]),
      LUNA,
      details(new Map([[8, comments]])),
    );
    expect(stagesOf(picked)).toStrictEqual(CODE_CATEGORIES);
  });

  it('[PKC-15] keeps other plan categories open after a new plan and one facts verdict', async () => {
    const comments = [
      said(T1, PLAN_READY),
      ...PLAN_CATEGORIES.map((stage) => verdict(T2, 'APPROVED', stage)),
      said(T3, 'PLAN READY round=2 planner=worker-11 model=claude-opus-5-5'),
      verdict('2026-12-12T19:30:00Z', 'CHANGES_REQUESTED', 'plan-review:facts'),
    ];
    expect(stagesOf(await planBoard(comments).picked())).toStrictEqual([
      'plan-review:criteria',
      'plan-review:standards',
      'plan-review:design',
    ]);
  });

  it('[PKC-16] keeps other code categories open after a merge withdrawal and one mechanics verdict', async () => {
    const comments = [
      said(T1, GREEN_READY),
      ...CODE_CATEGORIES.map((stage) => verdict(T2, 'APPROVED', stage)),
      said(T3, 'MERGE WITHDRAWN: a new commit on the head'),
      verdict('2026-12-12T19:30:00Z', 'CHANGES_REQUESTED', 'code-review:mechanics'),
    ];
    const picked = await chosen(
      board([issue(8, ['stage:code-review'])], [pull(80, 8)]),
      LUNA,
      details(new Map([[8, comments]])),
    );
    expect(stagesOf(picked)).toStrictEqual(CODE_CATEGORIES.slice(1));
  });

  it('[PKC-17] lists every category of a conflicted review before the next item', async () => {
    const issues = [issue(8, ['stage:code-review']), issue(9, ['stage:plan-review'])];
    const comments = new Map([
      [8, [said(T1, GREEN_READY)]],
      [9, [said(T1, PLAN_READY)]],
    ]);
    const found = {
      ...details(comments),
      conflicted: () => resolved(true),
    };
    const picked = await chosen(board(issues, [pull(80, 8)]), LUNA, found);
    expect(stagesOf(picked)).toStrictEqual([...CODE_CATEGORIES, ...PLAN_CATEGORIES.slice(0, 1)]);
  });
});
