import { describe, expect, it } from '@rstest/core';
import type { QueueState } from '@better-effect/zf-model';
import {
  conditionOf,
  missingInputOf,
  REQUIRED_INPUTS,
  routeOf,
  ROUTE_LINES,
  syntheticResult,
} from '../src/route.ts';
import type { RouteResult } from '../src/route.ts';
import {
  check,
  comment,
  endedOf,
  HEAD,
  itemOf,
  markersFor,
  pullOf,
  stampOf,
} from '@better-effect/zf-process-rules/testkit';
import type { ItemSeed } from '@better-effect/zf-process-rules/testkit';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const GRACE = 600_000;
const MERGED_AGO = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const APPROVED = (sha: string, stage = 'code-review'): string =>
  `VERDICT: APPROVED\nROUND: 1\nstage=${stage} reviewer=octo sha=${sha}`;
const PLAN_OK = [
  comment(1, 'PLAN READY round=1 planner=a', 1),
  comment(2, APPROVED('-', 'plan-review'), 2),
];

function route(seed: ItemSeed, queue?: QueueState): RouteResult {
  const snapshot = itemOf(seed);
  return routeOf({
    snapshot,
    queue,
    markers: markersFor(snapshot),
    vendor: 'claude',
    now: NOW,
    mergedOpenGraceMs: GRACE,
  });
}

function entryPath(result: RouteResult): string {
  return result.kind === 'entry' ? result.entry.path : `no-model:${result.result.releaseReason}`;
}

describe('route: unit tests generated from this BDD description: Given a snapshot of one item and its markers, When routeOf runs, Then the first matching line of the route table gives the route file, the responsibility file, or the result of a line that needs no model, and an inconsistent item goes to the stop file with the cause', () => {
  it('[ADRT-01] conditionOf drops fact codes and backticks and cuts at the first colon outside a code span', () => {
    expect(
      conditionOf(
        '- When the newest marker is a <fact>tracker.markers:question</fact> marker with no `ANSWER` after it: the asker missed',
      ),
    ).toBe('When the newest marker is a marker with no ANSWER after it');
    expect(
      conditionOf(
        '- When the newest verdict is a `VERDICT: APPROVED` for the current head: read `x`.',
      ),
    ).toBe('When the newest verdict is a VERDICT: APPROVED for the current head');
    expect(conditionOf('- Otherwise: go back')).toBe('Otherwise');
  });

  it('[ADRT-02] every line of the table is unique by file and condition', () => {
    const keys = ROUTE_LINES.map((line) => `${line.file}|${line.condition}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(
      ROUTE_LINES.some(
        (line) => line.file === 'in-plan' && line.condition === 'When the issue is closed',
      ),
    ).toBe(true);
  });

  it('[ADRT-03] a model line is a route file or a decision of the model, a mechanical line gives a file or a result', () => {
    expect(
      ROUTE_LINES.filter((line) => line.handling === 'model').map(
        (line) => `${line.file}:${line.condition}`,
      ),
    ).toContain('by-state:When the issue is in plan');
  });

  it('[ADRT-04] REQUIRED_INPUTS names each state of inputs-before-execution once with its markers', () => {
    expect(REQUIRED_INPUTS.map((input) => input.states.join('+'))).toStrictEqual([
      'plan-review',
      'red',
      'red-review',
      'code-review',
      'green+code-review+merge',
    ]);
  });

  it('[ADRT-05] waits on a person: handed-off waiting', () => {
    const result = route({ labels: ['stage:red', 'wait:owner'] });
    expect(
      result.kind === 'no-model' ? [result.result.outcome, result.result.releaseReason] : [],
    ).toStrictEqual(['handed-off', 'waiting']);
  });

  it('[ADRT-06] decide with a newest question or a disagreement: blocked and the label wait:owner', () => {
    for (const body of ['QUESTION', 'MODELS DISAGREE: a | b']) {
      const result = route({ labels: ['stage:decide'], issueComments: [comment(1, body, 1)] });
      expect(result.kind === 'no-model' ? result.result.effects : []).toStrictEqual([
        { kind: 'add-label', label: 'wait:owner' },
      ]);
    }
  });

  it('[ADRT-07] decide with an agreement of the models: blocked with no effect', () => {
    const result = route({
      labels: ['stage:decide'],
      issueComments: [comment(1, 'DECIDED BY MODELS option=a', 1)],
    });
    expect(
      result.kind === 'no-model' ? [result.result.releaseReason, result.result.effects] : [],
    ).toStrictEqual(['blocked', []]);
  });

  it('[ADRT-08] decide with a picked-by label of your vendor: failed stopped', () => {
    const result = route({ labels: ['stage:decide', 'picked-by:claude'] });
    expect(
      result.kind === 'no-model' ? [result.result.outcome, result.result.releaseReason] : [],
    ).toStrictEqual(['failed', 'stopped']);
  });

  it('[ADRT-09] decide that is open: the pick-an-option responsibility', () => {
    expect(entryPath(route({ labels: ['stage:decide'] }))).toBe(
      'responsibilities/decide/pick-an-option.md',
    );
    expect(entryPath(route({ labels: ['stage:decide', 'picked-by:codex'] }))).toBe(
      'responsibilities/decide/pick-an-option.md',
    );
  });

  it('[ADRT-10] a newest question marker with no answer after it: blocked and wait:owner', () => {
    const result = route({
      labels: ['stage:plan'],
      issueComments: [comment(1, '## Q1: what?', 1)],
    });
    expect(result.kind === 'no-model' ? result.result.effects : []).toStrictEqual([
      { kind: 'add-label', label: 'wait:owner' },
    ]);
  });

  it('[ADRT-42] by-state line 3 comes before line 4 and line 12: a newest question with no stage label or with two stage labels is blocked with wait:owner', () => {
    for (const labels of [[], ['stage:red', 'stage:green']]) {
      const result = route({ labels, issueComments: [comment(1, '## Q1: what?', 1)] });
      expect(result.kind === 'no-model' ? result.result.effects : []).toStrictEqual([
        { kind: 'add-label', label: 'wait:owner' },
      ]);
    }
    expect(entryPath(route({ labels: [] }))).toBe('no-model:stopped');
  });

  it('[ADRT-11] plan of a closed issue: completed done', () => {
    const result = route({ labels: ['stage:plan'], state: 'closed' });
    expect(
      result.kind === 'no-model' ? [result.result.outcome, result.result.releaseReason] : [],
    ).toStrictEqual(['completed', 'done']);
  });

  it('[ADRT-12] plan: the plan route', () => {
    expect(entryPath(route({ labels: ['stage:plan'] }))).toBe('routes/in-plan.md');
  });

  it('[ADRT-13] plan review with a verified marker: the confirm responsibility', () => {
    expect(
      entryPath(
        route({
          labels: ['stage:plan-review'],
          issueComments: [comment(1, 'VERIFIED sha=abc files=2', 1)],
        }),
      ),
    ).toBe('responsibilities/plan-review/confirm-a-verification.md');
  });

  it('[ADRT-14] plan review with an approved plan verdict: the verdict responsibility', () => {
    expect(entryPath(route({ labels: ['stage:plan-review'], issueComments: PLAN_OK }))).toBe(
      'responsibilities/plan-review/write-the-plan-verdict.md',
    );
  });

  it('[ADRT-15] plan review otherwise: the route by the conclusion', () => {
    expect(
      entryPath(
        route({
          labels: ['stage:plan-review'],
          issueComments: [comment(1, 'PLAN READY round=1 planner=a', 1)],
        }),
      ),
    ).toBe('routes/in-plan-review-by-conclusion.md');
  });

  it('[ADRT-16] red with an approved plan: the red route', () => {
    expect(entryPath(route({ labels: ['stage:red'], issueComments: PLAN_OK }))).toBe(
      'routes/in-red.md',
    );
  });

  it('[ADRT-17] red review: the test review responsibility', () => {
    expect(
      entryPath(
        route({
          labels: ['stage:red-review'],
          issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
        }),
      ),
    ).toBe('responsibilities/red-review/review-tests.md');
  });

  it('[ADRT-18] green with no tests ready marker: the green route', () => {
    expect(entryPath(route({ labels: ['stage:green'] }))).toBe('routes/in-green.md');
  });

  it('[ADRT-19] green with a frozen commit that the pull body names: the green route', () => {
    const result = route({
      labels: ['stage:green'],
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pullComments: [comment(2, APPROVED('abc1234', 'red-review'), 2)],
      pull: pullOf({ body: 'x\nRED-SHA: abc1234' }),
    });
    expect(entryPath(result)).toBe('routes/in-green.md');
  });

  const REVIEWING: ItemSeed = {
    labels: ['stage:code-review'],
    issueComments: [comment(1, 'GREEN READY round=1 worker=a sha=cccc', 1)],
  };

  it('[ADRT-20] code review of a conflicting pull: the conflict responsibility', () => {
    expect(entryPath(route({ ...REVIEWING, pull: pullOf({ mergeState: 'dirty' }) }))).toBe(
      'responsibilities/code-review/return-a-pr-with-a-conflict.md',
    );
  });

  it('[ADRT-21] code review with a failed check: the failed check responsibility', () => {
    expect(
      entryPath(route({ ...REVIEWING, pull: pullOf({ checks: [check('lint', 'failure')] }) })),
    ).toBe('responsibilities/code-review/return-a-pr-with-a-failed-check.md');
  });

  it('[ADRT-40] a failed review/verdict status is the verdict of the review, not a failed check of the code', () => {
    expect(
      entryPath(
        route({ ...REVIEWING, pull: pullOf({ checks: [check('review/verdict', 'failure')] }) }),
      ),
    ).toBe('responsibilities/code-review/review-code.md');
  });

  it('[ADRT-41] an abbreviated sha of a verdict is the same commit as the head in code review and in merge, and a sha under seven characters is not', () => {
    const short = HEAD.slice(0, 10);
    expect(
      entryPath(
        route({
          ...REVIEWING,
          pullComments: [comment(2, APPROVED(short), 2)],
          pull: pullOf({ checks: [check('review/verdict', 'success')] }),
        }),
      ),
    ).toBe('responsibilities/code-review/approve-code.md');
    expect(entryPath(route({ ...MERGING, pullComments: [comment(2, APPROVED(short), 2)] }))).toBe(
      'responsibilities/merge/queue-a-merge.md',
    );
    expect(
      entryPath(route({ ...MERGING, pullComments: [comment(2, APPROVED(HEAD.slice(0, 6)), 2)] })),
    ).toBe('responsibilities/merge/withdraw-a-merge-after-a-new-commit.md');
  });

  it('[ADRT-22] code review with a check that still runs: handed-off waiting', () => {
    expect(
      entryPath(route({ ...REVIEWING, pull: pullOf({ checks: [check('test', 'in_progress')] }) })),
    ).toBe('no-model:waiting');
  });

  it('[ADRT-23] code review with an approved verdict for the head and a successful verdict status: the approve responsibility', () => {
    const result = route({
      ...REVIEWING,
      pullComments: [comment(2, APPROVED(HEAD), 2)],
      pull: pullOf({ checks: [check('review/verdict', 'success')] }),
    });
    expect(entryPath(result)).toBe('responsibilities/code-review/approve-code.md');
  });

  it('[ADRT-24] code review otherwise: the review responsibility', () => {
    expect(entryPath(route({ ...REVIEWING, pull: pullOf() }))).toBe(
      'responsibilities/code-review/review-code.md',
    );
    expect(
      entryPath(
        route({
          ...REVIEWING,
          pullComments: [comment(2, APPROVED('old'), 2)],
          pull: pullOf({ checks: [check('review/verdict', 'success')] }),
        }),
      ),
    ).toBe('responsibilities/code-review/review-code.md');
  });

  const MERGING: ItemSeed = {
    labels: ['stage:merge'],
    issueComments: [comment(1, 'GREEN READY round=1 worker=a sha=cccc', 1)],
    pullComments: [comment(2, APPROVED(HEAD), 2)],
    pull: pullOf(),
  };
  const MERGED_ONLY: ItemSeed = {
    labels: ['stage:merge'],
    issueComments: [comment(1, 'GREEN READY round=1 worker=a sha=cccc', 1)],
  };

  it('[ADRT-25] merge of a merged pull with a closed issue: completed done, with an open issue: waiting', () => {
    const merged: QueueState = { state: 'MERGED', headSha: HEAD, entry: null, events: [] };
    expect(entryPath(route({ ...MERGING, state: 'closed' }, merged))).toBe('no-model:done');
    expect(entryPath(route(MERGING, merged))).toBe('no-model:waiting');
  });

  it('[ADRT-26] merge with a head that is not the approved commit: the withdraw responsibility', () => {
    expect(entryPath(route({ ...MERGING, pull: pullOf({ headSha: 'd'.repeat(40) }) }))).toBe(
      'responsibilities/merge/withdraw-a-merge-after-a-new-commit.md',
    );
  });

  it('[ADRT-27] merge queued on the approved head: handed-off waiting', () => {
    const queued: QueueState = { state: 'OPEN', headSha: HEAD, entry: 'queued', events: [] };
    expect(entryPath(route(MERGING, queued))).toBe('no-model:waiting');
  });

  it('[ADRT-28] merge not queued, or with no approved verdict: the merge route', () => {
    expect(
      entryPath(route(MERGING, { state: 'OPEN', headSha: HEAD, entry: null, events: [] })),
    ).toBe('responsibilities/merge/queue-a-merge.md');
    expect(entryPath(route({ labels: ['stage:merge'], pull: pullOf() }))).toBe(
      'routes/in-merge.md',
    );
  });

  it('[ADRT-43] merge after the queue ejected the PR: the ejection route, from the queue timeline, and a re-added PR is queued again', () => {
    const removed = {
      kind: 'removed',
      at: '2026-12-18T10:00:00Z',
      reason: 'merge_conflict',
    } as const;
    const added = { kind: 'added', at: '2026-12-18T11:00:00Z', reason: null } as const;
    const ejected: QueueState = {
      state: 'OPEN',
      headSha: HEAD,
      entry: null,
      events: [
        { ...added, at: '2026-12-18T09:00:00Z', beforeSha: null },
        { ...removed, beforeSha: HEAD },
      ],
    };
    expect(entryPath(route(MERGING, ejected))).toBe('routes/in-merge-after-an-ejection.md');
    const again: QueueState = {
      ...ejected,
      entry: 'queued',
      events: [...ejected.events, { ...added, beforeSha: null }],
    };
    expect(entryPath(route(MERGING, again))).toBe('no-model:waiting');
    const requeued: QueueState = { ...again, entry: null };
    expect(entryPath(route(MERGING, requeued))).toBe('responsibilities/merge/queue-a-merge.md');
  });

  it('[ADRT-68] a removal that is older than the newest approval of the code review does not eject the PR again, and a removal with no readable time does (valid, exceptional)', () => {
    const queueAt = (at: string): QueueState => ({
      state: 'OPEN',
      headSha: HEAD,
      entry: null,
      events: [{ kind: 'removed', at, reason: 'merge_conflict', beforeSha: HEAD }],
    });
    expect(entryPath(route(MERGING, queueAt('2020-01-01T00:00:00Z')))).toBe(
      'responsibilities/merge/queue-a-merge.md',
    );
    for (const at of ['2099-01-01T00:00:00Z', 'no time']) {
      expect(entryPath(route(MERGING, queueAt(at)))).toBe('routes/in-merge-after-an-ejection.md');
    }
  });

  it('[ADRT-44] merge of a PR that is not merge-ready any more (a failed check or a conflict): the withdraw responsibility; a failed Verdict job is not a reason', () => {
    const open: QueueState = { state: 'OPEN', headSha: HEAD, entry: null, events: [] };
    const withdraw = 'responsibilities/merge/withdraw-a-merge-that-is-not-ready.md';
    expect(
      entryPath(route({ ...MERGING, pull: pullOf({ checks: [check('lint', 'failure')] }) }, open)),
    ).toBe(withdraw);
    expect(entryPath(route({ ...MERGING, pull: pullOf({ mergeable: 'false' }) }, open))).toBe(
      withdraw,
    );
    expect(entryPath(route({ ...MERGING, pull: pullOf({ mergeState: 'dirty' }) }, open))).toBe(
      withdraw,
    );
    expect(
      entryPath(
        route({ ...MERGING, pull: pullOf({ checks: [check('Verdict', 'failure')] }) }, open),
      ),
    ).toBe('responsibilities/merge/queue-a-merge.md');
  });

  it('[ADRT-45] a PR closed and not merged after the stage began, in code review, ends with no model: blocked, wait:owner, and the line names the PR (valid)', () => {
    const result = route({ ...REVIEWING, endedPull: endedOf({ closedAt: stampOf(50) }) });
    expect(result.kind === 'no-model' ? result.result : undefined).toMatchObject({
      outcome: 'blocked',
      releaseReason: 'blocked',
      effects: [{ kind: 'add-label', label: 'wait:owner' }],
      routeLine:
        'by-state: When the item has a PR of its branch, and the PR is closed and not merged',
    });
  });

  it('[ADRT-46] a merged PR with an open issue older than the grace ends with no model in merge: blocked, wait:owner (invalid)', () => {
    const result = route({
      ...MERGED_ONLY,
      endedPull: endedOf({ state: 'merged', mergedAt: MERGED_AGO(20) }),
    });
    expect(result.kind === 'no-model' ? result.result : undefined).toMatchObject({
      outcome: 'blocked',
      effects: [{ kind: 'add-label', label: 'wait:owner' }],
      routeLine: 'in-merge: When the PR is merged and the issue is still open',
    });
  });

  it('[ADRT-47] a PR merged inside the grace keeps the old route: waiting with no label, also when only the ended fact holds the merge (exceptional)', () => {
    const waiting = {
      outcome: 'handed-off',
      releaseReason: 'waiting',
      effects: [],
    };
    const found = route({
      ...MERGED_ONLY,
      endedPull: endedOf({ state: 'merged', mergedAt: MERGED_AGO(2) }),
    });
    expect(found.kind === 'no-model' ? found.result : undefined).toMatchObject(waiting);
    const supplied = route({
      ...MERGING,
      pull: pullOf({ state: 'merged', mergedAt: MERGED_AGO(2) }),
    });
    expect(supplied.kind === 'no-model' ? supplied.result : undefined).toMatchObject(waiting);
  });

  it('[ADRT-48] a closed PR in plan review and a merged PR in code review do not end the route (valid)', () => {
    expect(
      entryPath(
        route({
          labels: ['stage:plan-review'],
          issueComments: PLAN_OK,
          endedPull: endedOf({ closedAt: stampOf(50) }),
        }),
      ),
    ).toBe('responsibilities/plan-review/write-the-plan-verdict.md');
    const merged = route({
      ...REVIEWING,
      endedPull: endedOf({ state: 'merged', mergedAt: MERGED_AGO(20) }),
    });
    expect(merged.kind).toBe('entry');
  });

  it('[ADRT-49] a closed PR from before the stage began, a PR of a fork and a close that a blocked release followed give no park, and the item routes by its state (invalid)', () => {
    const before = route({ ...REVIEWING, endedPull: endedOf({ closedAt: stampOf(0) }) });
    expect(before.kind).toBe('entry');
    const fork = route({
      ...REVIEWING,
      endedPull: endedOf({ closedAt: stampOf(50), crossRepository: true }),
    });
    expect(fork.kind).toBe('entry');
    const parked = route({
      ...REVIEWING,
      issueComments: [
        ...(REVIEWING.issueComments ?? []),
        comment(9, 'RELEASED stage=code-review worker=a reason=blocked run=r', 60),
      ],
      endedPull: endedOf({ closedAt: stampOf(50) }),
    });
    expect(parked.kind).toBe('entry');
  });

  it('[ADRT-50] an old merged PR of an earlier cycle in red is no source of markers: the red route ignores it (exceptional)', () => {
    const result = route({
      labels: ['stage:red'],
      issueComments: [
        comment(1, 'VERDICT: APPROVED\nROUND: 1\nstage=plan-review reviewer=a sha=-', 1),
      ],
      endedPull: endedOf({ state: 'merged', mergedAt: stampOf(0) }),
    });
    expect(result.kind).toBe('entry');
  });

  it('[ADRT-29] no stage label: failed stopped, step by-state', () => {
    const result = route({ labels: [] });
    expect(
      result.kind === 'no-model'
        ? [result.result.outcome, result.result.releaseReason, result.result.step]
        : [],
    ).toStrictEqual(['failed', 'stopped', 'by-state']);
  });

  it('[ADRT-30] the stage approval: failed stopped', () => {
    expect(entryPath(route({ labels: ['stage:approval'] }))).toBe('no-model:stopped');
  });

  it('[ADRT-31] only review/verdict pending is not a check that still runs', () => {
    const pending = route({
      ...REVIEWING,
      pull: pullOf({ checks: [check('review/verdict', 'pending'), check('CI', 'pending')] }),
    });
    expect(entryPath(pending)).toBe('responsibilities/code-review/review-code.md');
  });

  it('[ADRT-32] two stage labels: the stop file, and the line names both', () => {
    const result = route({ labels: ['stage:red', 'stage:green'] });
    expect(result.kind === 'entry' ? [result.entry.path, result.entry.line] : []).toStrictEqual([
      'responsibilities/any-stage/stop-an-inconsistent-item.md',
      'two stage labels: stage:red, stage:green',
    ]);
  });

  it('[ADRT-33] green with a frozen commit and no RED-SHA line in the pull body: inconsistent', () => {
    const result = route({
      labels: ['stage:green'],
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pullComments: [comment(2, APPROVED('abc1234', 'red-review'), 2)],
      pull: pullOf({ body: 'no line' }),
    });
    expect(result.kind === 'entry' ? result.entry.line : '').toBe(
      'frozen line: the PR body names none, the frozen commit is abc1234 (https://example.test/c/2)',
    );
  });

  it('[ADRT-34] green with tests ready that no approving verdict reviewed: inconsistent with the sha', () => {
    const result = route({
      labels: ['stage:green'],
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pull: pullOf(),
    });
    expect(result.kind === 'entry' ? result.entry.line : '').toBe(
      'frozen commit: no approving test verdict reviewed RED READY sha=abc1234',
    );
  });

  it('[ADRT-35] plan review without a plan ready or verified marker: no model turn, blocked with wait:owner, and the line names the missing input (invalid)', () => {
    const result = route({ labels: ['stage:plan-review'] });
    expect(result.kind).toBe('no-model');
    expect(result.kind === 'no-model' ? result.result : undefined).toMatchObject({
      outcome: 'blocked',
      releaseReason: 'blocked',
      effects: [{ kind: 'add-label', label: 'wait:owner' }],
      routeLine: 'NEEDS-HUMAN missing input of plan-review: a plan-ready or verified marker',
    });
  });

  it('[ADRT-36] red without an approving plan verdict, red review without tests ready, code review without green ready: no model turn, blocked, and each line names its input (invalid)', () => {
    const lines = [
      [['stage:red'], 'NEEDS-HUMAN missing input of red: an approving plan verdict'],
      [['stage:red-review'], 'NEEDS-HUMAN missing input of red-review: a tests-ready marker'],
      [
        ['stage:code-review'],
        'NEEDS-HUMAN missing input of code-review: an implementation-ready marker',
      ],
    ] as const;
    for (const [labels, line] of lines) {
      const result = route({ labels: [...labels] });
      expect(result.kind === 'no-model' ? result.result.routeLine : '').toBe(line);
      expect(result.kind === 'no-model' ? result.result.outcome : '').toBe('blocked');
    }
  });

  it('[ADRT-36B] an item that waits on a person or whose newest marker is a question is not reached by the missing-input line, and an item with its input still runs (valid, exceptional)', () => {
    expect(entryPath(route({ labels: ['stage:red', 'wait:owner'] }))).toBe('no-model:waiting');
    const ready = route({
      labels: ['stage:plan-review'],
      issueComments: [comment(1, 'PLAN READY round=1 planner=a model=m', 1)],
    });
    expect(ready.kind === 'entry' ? ready.entry.path : '').not.toBe(
      'responsibilities/any-stage/stop-an-inconsistent-item.md',
    );
    expect(ready.kind).toBe('entry');
  });

  it('[ADRT-37] missingInputOf is undefined for plan and decide and for merge with no tests ready', () => {
    const snapshot = itemOf();
    expect(missingInputOf('plan', snapshot, [])).toBeUndefined();
    expect(missingInputOf('decide', snapshot, [])).toBeUndefined();
    expect(missingInputOf('merge', snapshot, [])).toBeUndefined();
  });

  it('[ADRT-38] syntheticResult pairs the release with the outcome and names the route line', () => {
    const line = ROUTE_LINES[0];
    expect(line).toBeDefined();
    if (line === undefined) return;
    const pairs = (['waiting', 'blocked', 'done', 'stopped'] as const).map((release) => {
      const result = syntheticResult(release, line, undefined);
      return `${release}:${result.outcome}`;
    });
    expect(pairs).toStrictEqual([
      'waiting:handed-off',
      'blocked:blocked',
      'done:completed',
      'stopped:failed',
    ]);
    expect(syntheticResult('waiting', line, undefined).summary).toBe(
      'no model turn: by-state: When the issue waits on a person',
    );
  });

  it('[ADRT-69] each form of an answer ends the question before it, a newer question stops the issue again, and an answer to a review ends no question (valid, invalid)', () => {
    const planned = (...bodies: readonly string[]): string => {
      const issueComments = bodies.map((body, at) => comment(at + 1, body));
      return entryPath(route({ labels: ['stage:plan'], issueComments }));
    };
    const question = '## Q12: Which form does the runner read?';
    for (const answer of [
      'ANSWER Q432 (owner, 29 Dec 2026): A',
      'ANSWER (Q366, owner, 27 Dec 2026): C',
      'ANSWER (by decision, DL-600): yes',
      'ANSWER (owner desk, 28 Dec 2026): B',
    ]) {
      expect([
        planned(question, answer),
        planned(question, answer, '## Q13: And the next one?'),
      ]).toStrictEqual(['routes/in-plan.md', 'no-model:blocked']);
    }
    expect(planned(question, 'ANSWER to the round-5 plan-review findings (worker-9)')).toBe(
      'no-model:blocked',
    );
  });
});
