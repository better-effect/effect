import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type {
  ClaimChecksConfig,
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
  WorkState,
} from '@better-effect/zf-model';
import { SAMPLE_SHA, sampleIssue, samplePull, sampleSnapshot } from '@better-effect/zf-testkit';
import { buildsOnLine, claimStartCheck, mainCauseOf, testsStageOf } from '../src/claim-checks.ts';
import type { StartRefusal } from '../src/claim-checks.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import { candidateRig } from '../src/testkit/candidate-rig.ts';
import { comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';

const ISSUE = 7;
const PLAN = `PLAN READY round=1 planner=a model=m\n<!-- red-files\ntest/a.spec.ts\n-->`;
const EMPTY_PLAN = 'PLAN READY round=1 planner=a model=m\nRED files: none';
const TESTS = `RED READY round=1 worker=b model=m sha=${SAMPLE_SHA}`;
const CODE = `GREEN READY round=1 worker=c model=m sha=${SAMPLE_SHA}`;
const APPROVED = `VERDICT: APPROVED\nstage=red-review reviewer=d sha=${SAMPLE_SHA}`;
const PLAN_APPROVED = 'VERDICT: APPROVED\nstage=plan-review reviewer=d';
const CHANGES = `VERDICT: CHANGES_REQUESTED\nstage=red-review reviewer=d sha=${SAMPLE_SHA}`;
const CAUSE = `CI RED Tests\n\n- Head: ${SAMPLE_SHA}\n- cause outside the PR: #9`;

const said = (...bodies: readonly string[]): readonly TrackerComment[] =>
  bodies.map((body, at) => comment(at + 1, `2026-12-18T0${String(at + 1)}:00:00Z`, body));

interface Seed {
  readonly body?: string;
  readonly comments?: readonly TrackerComment[];
  readonly others?: readonly Partial<IssueSnapshot>[];
  readonly refs?: readonly string[];
  readonly pull?: PullSnapshot;
}

interface World {
  readonly r: Rig;
  readonly check: (
    state: WorkState,
    checks: ClaimChecksConfig,
  ) => Promise<StartRefusal | undefined>;
}

function worldOf(state: WorkState, seed: Seed = {}): World {
  const issue = sampleIssue({
    number: ISSUE,
    labels: [`stage:${state}`],
    body: seed.body ?? 'Plain text.',
  });
  const others = (seed.others ?? []).map((other) => sampleIssue({ labels: [], ...other }));
  const r = rig({ issues: [issue, ...others] });
  const snapshot = sampleSnapshot({
    issue,
    issueComments: seed.comments ?? [],
    claimRefs: seed.refs ?? [],
    pull: seed.pull,
    pullComments: [],
    blockers: [],
  });
  return {
    r,
    check: async (at, checks) => {
      const done = await claimStartCheck(r.ports, { snapshot, state: at, checks })({});
      return done.kind === 'ok' ? done.value : panic(new Error(`the check ended ${done.kind}`));
    },
  };
}

const ALL: ClaimChecksConfig = { mainRed: true, buildsOn: true, approvedTests: true };

describe('the checks before a claim', () => {
  it('[CSC-01] a plan whose body builds on an open issue is skipped with the reason and nothing is written (valid)', async () => {
    for (const phrase of ['Builds on #9.', 'It is blocked by #9', 'This needs #8 and #9']) {
      const { r, check } = worldOf('plan', { body: phrase, others: [{ number: 9 }] });
      expect(await check('plan', { buildsOn: true })).toMatchObject({
        kind: 'skip',
        code: 'blocker',
        why: 'the body builds on the open issue #9',
      });
      expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([]);
      expect(r.tracker.calls.every((call) => call.method === 'issue')).toBe(true);
    }
  });

  it('[CSC-02] a closed issue, a missing issue, a tracking issue and an issue that waits back hold no plan (invalid)', async () => {
    const free: readonly Partial<IssueSnapshot>[][] = [
      [{ number: 9, state: 'closed' }],
      [],
      [{ number: 9, labels: ['epic'] }],
      [{ number: 9, body: `Depends on #${String(ISSUE)}` }],
      [{ number: 9, body: `It needs #${String(ISSUE)}` }],
    ];
    for (const others of free) {
      const { check } = worldOf('plan', { body: 'Builds on #9.', others });
      expect(await check('plan', { buildsOn: true })).toBeUndefined();
    }
  });

  it('[CSC-03] code blocks, code spans, negated words and a plain mention name no issue (invalid)', () => {
    const fence = '```';
    expect(buildsOnLine(`${fence}\nneeds #3\n${fence}\nSee #4. It is not blocked by #5.`)).toEqual(
      [],
    );
    expect(buildsOnLine('`builds on #3` and no longer needs #6')).toEqual([]);
    expect(buildsOnLine('Needs #1, #2 and #3. Blocked by #1.')).toEqual([1, 2, 3]);
  });

  it('[CSC-04] a read of the named issue that fails gives no answer and no claim (exceptional)', async () => {
    const { r, check } = worldOf('plan', { body: 'Builds on #9.', others: [{ number: 9 }] });
    r.tracker.failNext('issue', 'permission-denied');
    expect(await check('plan', { buildsOn: true })).toMatchObject({ kind: 'unknown' });
  });

  it('[CSC-05] an open cause that the newest failed check of the head names becomes a dependency (valid)', async () => {
    for (const state of ['green', 'code-review'] as const) {
      const { r, check } = worldOf(state, {
        comments: said(CAUSE),
        others: [{ number: 9 }],
        pull: samplePull(3, { headSha: SAMPLE_SHA }),
      });
      expect(await check(state, { mainRed: true })).toMatchObject({
        kind: 'skip',
        code: 'blocker',
      });
      expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([9]);
    }
  });

  it('[CSC-06] a closed cause, another head, no PR and a newer failed check with no cause change nothing (invalid)', async () => {
    const pull = samplePull(3, { headSha: SAMPLE_SHA });
    const cases: readonly Seed[] = [
      { comments: said(CAUSE), others: [{ number: 9, state: 'closed' }], pull },
      {
        comments: said(CAUSE),
        others: [{ number: 9 }],
        pull: { ...pull, headSha: 'f'.repeat(40) },
      },
      { comments: said(CAUSE), others: [{ number: 9 }] },
      {
        comments: said(CAUSE, `CI RED Lint\n- Head: ${SAMPLE_SHA}`),
        others: [{ number: 9 }],
        pull,
      },
    ];
    for (const seed of cases) {
      const { r, check } = worldOf('green', seed);
      expect(await check('green', { mainRed: true })).toBeUndefined();
      expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([]);
    }
    expect(mainCauseOf(sampleSnapshot({ pull: undefined }))).toStrictEqual([]);
  });

  it('[CSC-07] green with RED files goes back to red with no RED READY, and to red review with no approval (valid)', async () => {
    const cases = [
      { comments: said(PLAN, PLAN_APPROVED), to: 'red' },
      { comments: said(PLAN, PLAN_APPROVED, TESTS), to: 'red-review' },
      { comments: said(PLAN, TESTS, CHANGES, TESTS), to: 'red-review' },
      { comments: said(PLAN, TESTS, APPROVED, TESTS), to: 'red-review' },
    ];
    for (const { comments, to } of cases) {
      const { r, check } = worldOf('green', { comments });
      expect(await check('green', { approvedTests: true })).toMatchObject({
        kind: 'skip',
        code: 'stage-moved',
      });
      expect(r.tracker.labelsOf(ISSUE)).toStrictEqual([`stage:${to}`]);
      expect(r.log.events).toContainEqual({
        event: 'stage-corrected',
        detail: { issue: ISSUE, from: 'green', to },
      });
    }
  });

  it('[CSC-08] approved tests, a plan with no RED files, no plan, earlier code and the word of a person stay in green (valid)', () => {
    const stays = [
      said(PLAN, TESTS, APPROVED),
      said(PLAN, TESTS, 'VERDICT: APPROVED'),
      said(EMPTY_PLAN, PLAN_APPROVED),
      said(TESTS),
      said(PLAN, CODE),
      said(PLAN, TESTS, 'APPROVED BY A PERSON'),
      said(PLAN, 'ANSWER (Q12): stage: green'),
    ];
    for (const issueComments of stays) {
      const issue = sampleIssue({ number: ISSUE, body: 'Plain text.' });
      const snapshot = sampleSnapshot({
        issue,
        issueComments,
        pull: undefined,
        pullComments: [],
      });
      expect(testsStageOf(snapshot)).toBeUndefined();
    }
  });

  it('[CSC-09] a verdict that stands in a review of the PR counts as the approval (valid)', () => {
    const review = {
      author: 'octo',
      state: 'COMMENTED',
      body: APPROVED,
      submittedAt: '2026-12-18T09:00:00Z',
      trusted: true,
      url: 'https://example.test/r',
      id: 1,
      commitId: SAMPLE_SHA,
    };
    const snapshot = sampleSnapshot({
      issue: sampleIssue({ number: ISSUE, body: 'Plain text.' }),
      issueComments: said(PLAN, TESTS),
      pullComments: [],
      pull: samplePull(3, { reviews: [review] }),
    });
    expect(testsStageOf(snapshot)).toBeUndefined();
  });

  it('[CSC-10] a standing claim ref of green and a refused write move no label (exceptional)', async () => {
    const comments = said(PLAN, PLAN_APPROVED);
    const held = worldOf('green', { comments, refs: [`refs/heads/claim/green-${String(ISSUE)}`] });
    expect(await held.check('green', ALL)).toBeUndefined();
    const refused = worldOf('green', { comments });
    refused.r.tracker.failNext('swapLabel', 'permission-denied');
    expect(await refused.check('green', ALL)).toMatchObject({ kind: 'unknown' });
    expect(refused.r.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:green']);
  });

  it('[CSC-11] with every key off, and in a state that a check does not name, nothing is read or written (valid)', async () => {
    const seed = { body: 'Builds on #9.', comments: said(PLAN), others: [{ number: 9 }] };
    for (const [state, checks] of [
      ['plan', {}],
      ['green', {}],
      ['red', ALL],
      ['merge', ALL],
    ] as const) {
      const { r, check } = worldOf(state, seed);
      expect(await check(state, checks)).toBeUndefined();
      expect(r.tracker.calls).toStrictEqual([]);
    }
  });

  it('[CSC-12] a claim walk takes the plan with the key off and skips it with the key on (valid, invalid)', async () => {
    for (const buildsOn of [false, true]) {
      const issue = sampleIssue({
        number: ISSUE,
        labels: ['stage:plan'],
        body: 'Builds on #9.',
        createdAt: '2026-12-17T10:00:00Z',
      });
      const r = candidateRig({ issues: [issue, sampleIssue({ number: 9, labels: [] })] });
      const ports = { ...r.ports, claimChecks: { buildsOn } };
      const done = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
      expect(done.kind === 'ok' ? done.value.claimed.length : done.kind).toBe(buildsOn ? 0 : 1);
    }
  });
});
