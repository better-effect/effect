import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  APPROVED_HINT,
  choose,
  claimRef,
  EXIT_USAGE,
  lineOf,
  NOTHING,
  OWN_HINT,
  pick,
  STALE_HINT,
  UNMOVED_HINT,
  USAGE,
} from '../src/index.ts';
import type { Board, Comment, Details, Issue, PullRequest, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const PLAN_STAGES = [
  'plan-review:facts',
  'plan-review:criteria',
  'plan-review:standards',
  'plan-review:design',
];
const CODE_STAGES = [
  'code-review:mechanics',
  'code-review:tests',
  'code-review:bugs',
  'code-review:standards',
];
const NOW = Date.parse('2026-12-12T20:00:00Z');
const FUTURE = '2026-12-12T20:30:00Z';
const PAST = '2026-12-12T19:00:00Z';
const T1 = '2026-12-12T18:00:00Z';
const T2 = '2026-12-12T18:30:00Z';
const T3 = '2026-12-12T19:00:00Z';
const T4 = '2026-12-12T19:30:00Z';
const T5 = '2026-12-12T19:50:00Z';

function said(createdAt: string, body: string, trusted = true): Comment {
  return { createdAt, body, trusted };
}

function planReady(createdAt = T1, round = 1): Comment {
  return said(
    createdAt,
    `PLAN READY round=${String(round)} planner=worker-11 model=claude-opus-5-5`,
  );
}

function greenReady(): Comment {
  return said(T1, 'GREEN READY round=1 worker=worker-4 model=claude-opus-5-5 sha=abc');
}

function verdict(createdAt: string, word: string, stage: string, more = ''): Comment {
  return said(
    createdAt,
    `VERDICT: ${word}\nROUND: 1\nstage=${stage} round=1 reviewer=worker-9 model=gpt-6-luna${more} sha=-`,
  );
}

function approvals(createdAt: string, stages: readonly string[]): readonly Comment[] {
  return stages.map((stage) => verdict(createdAt, 'APPROVED', stage));
}

function claim(createdAt: string, stage: string, until = FUTURE): Comment {
  return said(
    createdAt,
    `CLAIM stage=${stage} worker=worker-5 model=gpt-6-luna lease-until=${until}`,
  );
}

function issue(number: number, stage: string): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels: [`stage:${stage}`],
    createdAt: '2026-12-01',
    body: '',
    blockedBy: 0,
    blocking: 0,
  };
}

function pull(number: number, issueNumber: number): PullRequest {
  return {
    number,
    draft: false,
    branch: `issue-${String(issueNumber)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issueNumber)}`,
    trusted: true,
    sameRepository: true,
  };
}

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function detailsOf(comments: ReadonlyMap<number, readonly Comment[]>, dirty = false): Details {
  return {
    comments: (number) => resolved(comments.get(number) ?? []),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
    conflicted: () => resolved(dirty),
  };
}

interface Asked {
  readonly board: Board;
  readonly details: Details;
  readonly states?: readonly string[];
  readonly worker?: string;
  readonly model?: string;
}

async function linesOf(asked: Asked): Promise<readonly string[]> {
  const args = ['--worker', asked.worker ?? 'worker-1', '--model', asked.model ?? 'gpt-6-luna'];
  const states = asked.states === undefined ? [] : ['--states', asked.states.join(',')];
  const outcome = valueOf(
    await runOp(
      pick([...args, ...states, '--limit', '100'], {
        board: () => resolved(asked.board),
        details: () => asked.details,
        vendorRules: () => [
          { prefix: 'claude-', vendor: 'Anthropic' },
          { prefix: 'gpt-', vendor: 'OpenAI' },
        ],
      }),
    ),
  );
  return outcome.lines;
}

function planItem(comments: readonly Comment[], refs: readonly string[] = []): Asked {
  return {
    board: { issues: [issue(7, 'plan-review')], pulls: [], claimRefs: new Set(refs), now: NOW },
    details: detailsOf(new Map([[7, comments]])),
    states: PLAN_STAGES,
  };
}

function codeItem(comments: readonly Comment[]): Asked {
  return {
    board: {
      issues: [issue(8, 'code-review')],
      pulls: [pull(80, 8)],
      claimRefs: new Set(),
      now: NOW,
    },
    details: detailsOf(new Map([[8, comments]])),
    states: CODE_STAGES,
  };
}

function planLines(stages: readonly string[], hint = ''): readonly string[] {
  const end = hint === '' ? '' : ` (${hint})`;
  return stages.map((stage) => `#7 ${stage} priority:P2 no-pr issue 7${end}`);
}

function codeLines(stages: readonly string[]): readonly string[] {
  return stages.map((stage) => `#8 ${stage} priority:P2 pr=#80 issue 8`);
}

describe('pick review categories: unit tests generated from this BDD description: Given an item in plan review or code review, When the pick command gets review categories in --states, Then it prints one line for each open category with its own claim and its own verdicts, and a caller that names whole states gets the whole review as before', () => {
  it('[PKC-01] prints the four plan review categories of an item, in their fixed order', async () => {
    expect(await linesOf(planItem([planReady()]))).toStrictEqual(planLines(PLAN_STAGES));
  });

  it('[PKC-02] prints the four code review categories of an item with a ready PR, in their fixed order', async () => {
    expect(await linesOf(codeItem([greenReady()]))).toStrictEqual(codeLines(CODE_STAGES));
  });

  it('[PKC-03] hides a category that has an approving verdict after the ready marker', async () => {
    const comments = [planReady(), ...approvals(T2, PLAN_STAGES.slice(0, 2))];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(PLAN_STAGES.slice(2)));
  });

  it('[PKC-04] hides only the category whose verdict requests changes', async () => {
    const comments = [planReady(), verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts')];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(PLAN_STAGES.slice(1)));
  });

  it('[PKC-05] opens only the category that requested changes when a new round of the plan is ready', async () => {
    const comments = [
      planReady(),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts'),
      ...approvals(T2, PLAN_STAGES.slice(1)),
      planReady(T3, 2),
    ];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(['plan-review:facts']));
  });

  it('[PKC-06] opens every category again when a new plan is ready after four approvals', async () => {
    const comments = [planReady(), ...approvals(T2, PLAN_STAGES), planReady(T3, 2)];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(PLAN_STAGES));
  });

  it('[PKC-07] keeps a live category claim away from other workers and lists it first for its holder', async () => {
    const item = planItem(
      [planReady(), claim(T5, 'plan-review:criteria')],
      ['claim/plan-review-criteria-7'],
    );
    const free = PLAN_STAGES.filter((stage) => stage !== 'plan-review:criteria');
    expect(await linesOf(item)).toStrictEqual(planLines(free));
    expect(await linesOf({ ...item, worker: 'worker-5' })).toStrictEqual([
      ...planLines(['plan-review:criteria'], OWN_HINT),
      ...planLines(free),
    ]);
  });

  it('[PKC-08] offers a category with an expired or released claim, with the hint to delete its ref', async () => {
    const refs = ['claim/plan-review-facts-7'];
    const expired = [planReady(), claim(T2, 'plan-review:facts', PAST)];
    const released = [
      planReady(),
      claim(T4, 'plan-review:facts'),
      said(T5, 'RELEASED stage=plan-review:facts worker=worker-5 lease-until=none reason=handoff'),
    ];
    for (const comments of [expired, released]) {
      expect(await linesOf(planItem(comments, refs))).toStrictEqual([
        ...planLines(['plan-review:facts'], STALE_HINT),
        ...planLines(PLAN_STAGES.slice(1)),
      ]);
    }
  });

  it('[PKC-09] lists the categories of a plan to a worker of another vendor than the planner only', async () => {
    const item = planItem([planReady()]);
    expect(await linesOf({ ...item, model: 'claude-sonnet-5-5' })).toStrictEqual([NOTHING]);
    expect(await linesOf(item)).toStrictEqual(planLines(PLAN_STAGES));
  });

  it('[PKC-10] takes only the named category, and a named whole state wins over its categories', async () => {
    const item = planItem([planReady()]);
    expect(await linesOf({ ...item, states: ['plan-review:design'] })).toStrictEqual(
      planLines(['plan-review:design']),
    );
    expect(await linesOf({ ...item, states: ['plan-review', 'plan-review:design'] })).toStrictEqual(
      planLines(['plan-review']),
    );
  });

  it('[PKC-11] rejects a category that its state does not have, with the usage line', async () => {
    const item = planItem([planReady()]);
    for (const stage of ['plan-review:bogus', 'red-review:facts', 'plan-review:facts:x', 'plan:']) {
      expect(await linesOf({ ...item, states: [stage] })).toStrictEqual([USAGE]);
    }
    expect(EXIT_USAGE).toBe(2);
  });

  it('[PKC-12] treats a whole verdict as a verdict of every category, and a whole claim as a claim of the item', async () => {
    const changes = [planReady(), said(T2, 'VERDICT: CHANGES_REQUESTED\nROUND: 1')];
    expect(await linesOf(planItem(changes))).toStrictEqual([NOTHING]);
    const approved = [planReady(), said(T2, 'VERDICT: APPROVED\nROUND: 1')];
    expect(await linesOf(planItem(approved))).toStrictEqual(
      planLines(['plan-review'], UNMOVED_HINT),
    );
    const claimed = planItem([planReady(), claim(T5, 'plan-review')], ['claim/plan-review-7']);
    expect(await linesOf(claimed)).toStrictEqual([NOTHING]);
    expect(await linesOf({ ...claimed, worker: 'worker-5' })).toStrictEqual(
      planLines(['plan-review'], OWN_HINT),
    );
  });

  it('[PKC-13] names the claim ref of a category with a dash, and keeps the name of a whole state', () => {
    expect(claimRef('plan-review:facts', 7)).toBe('claim/plan-review-facts-7');
    expect(claimRef('plan', 7)).toBe('claim/plan-7');
  });

  it('[PKC-14] opens all code review categories again after a merge withdrawal', async () => {
    const comments = [
      greenReady(),
      ...approvals(T2, CODE_STAGES),
      said(T3, 'MERGE WITHDRAWN: a new commit on the head'),
    ];
    expect(await linesOf(codeItem(comments))).toStrictEqual(codeLines(CODE_STAGES));
    const again = [...comments, verdict(T4, 'CHANGES_REQUESTED', 'code-review:mechanics')];
    expect(await linesOf(codeItem(again))).toStrictEqual(codeLines(CODE_STAGES.slice(1)));
  });

  it('[PKC-15] keeps the other plan categories open after a new plan and one verdict', async () => {
    const comments = [
      planReady(),
      ...approvals(T2, PLAN_STAGES),
      planReady(T3, 2),
      verdict(T4, 'CHANGES_REQUESTED', 'plan-review:facts'),
    ];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(PLAN_STAGES.slice(1)));
  });

  it('[PKC-16] lists every category of a conflicted review before the next item', async () => {
    const comments = new Map([
      [7, [planReady()]],
      [8, [greenReady()]],
    ]);
    const lines = await linesOf({
      board: {
        issues: [issue(7, 'plan-review'), issue(8, 'code-review')],
        pulls: [pull(80, 8)],
        claimRefs: new Set(),
        now: NOW,
      },
      details: detailsOf(comments, true),
      states: [...PLAN_STAGES, ...CODE_STAGES],
    });
    expect(lines).toStrictEqual([...codeLines(CODE_STAGES), ...planLines(PLAN_STAGES)]);
  });

  it('[PKC-17] prints the whole review with the approved hint when each category approves and the label did not move', async () => {
    const plan = [planReady(), ...approvals(T2, PLAN_STAGES)];
    expect(await linesOf(planItem(plan))).toStrictEqual(planLines(['plan-review'], UNMOVED_HINT));
    const code = [greenReady(), ...approvals(T2, CODE_STAGES)];
    expect(await linesOf(codeItem(code))).toStrictEqual([
      `#8 code-review priority:P2 pr=#80 issue 8 (${APPROVED_HINT})`,
    ]);
  });

  it('[PKC-18] a category marker of an account that is not trusted, and a waived approval, close nothing', async () => {
    const strange = said(T2, 'VERDICT: APPROVED\nROUND: 1\nstage=plan-review:facts', false);
    const waived = verdict(T2, 'APPROVED', 'plan-review:criteria', ' independence=waived');
    const comments = [planReady(), strange, waived];
    expect(await linesOf(planItem(comments))).toStrictEqual(planLines(PLAN_STAGES));
  });

  it('[PKC-19] a category claim that nobody beats ends two leases after its last edit', async () => {
    const forgotten = [planReady(), claim(T2, 'plan-review:facts', '2026-12-13T20:00:00Z')];
    expect(await linesOf(planItem(forgotten, ['claim/plan-review-facts-7']))).toStrictEqual([
      ...planLines(['plan-review:facts'], STALE_HINT),
      ...planLines(PLAN_STAGES.slice(1)),
    ]);
  });

  it('[PKC-20] from round 3 of a category its earlier reviewer is barred from that category only', async () => {
    const comments = [
      planReady(),
      verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts'),
      planReady(T3, 2),
      verdict(T4, 'CHANGES_REQUESTED', 'plan-review:facts'),
      planReady(T5, 3),
    ];
    const item = planItem(comments);
    expect(await linesOf({ ...item, worker: 'worker-9' })).toStrictEqual(
      planLines(PLAN_STAGES.slice(1)),
    );
    expect(await linesOf(item)).toStrictEqual(planLines(PLAN_STAGES));
  });

  it('[PKC-21] a caller that names whole states gets one line for the whole review, also when a category has a verdict', async () => {
    const whole: Worker = {
      id: 'worker-1',
      model: 'gpt-6-luna',
      vendor: 'OpenAI',
      states: ['plan-review'],
    };
    const verdicts = [
      [],
      [verdict(T2, 'CHANGES_REQUESTED', 'plan-review:facts')],
      [verdict(T2, 'APPROVED', 'plan-review:facts')],
      approvals(T2, PLAN_STAGES),
    ];
    for (const comments of verdicts) {
      const item = planItem([planReady(), ...comments]);
      const chosen = valueOf(await runOp(choose(item.board, whole, item.details)));
      expect(chosen.map(lineOf)).toStrictEqual(planLines(['plan-review']));
      expect(await linesOf({ ...item, states: ['plan-review'] })).toStrictEqual(
        planLines(['plan-review']),
      );
    }
  });
});
