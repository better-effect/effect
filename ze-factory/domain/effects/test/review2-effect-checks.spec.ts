import { describe, expect, it } from '@rstest/core';
import type {
  PullSnapshot,
  ResultEffect,
  TrackerComment,
  TrackerReview,
  WorkState,
} from '@better-effect/zf-model';
import { checkEffect } from '../src/effect-check.ts';
import type { CheckEnv, CheckExtras, Refusal } from '../src/effect-check.ts';
import { itemMarkersOf } from '../src/effect-checks.ts';
import type { CheckFacts } from '../src/effect-checks.ts';
import type { Gathered } from '../src/effect-gather.ts';
import { grantLinkOf } from '@better-effect/zf-process-rules';
import { tableOf } from '../src/transitions.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SHA,
  sampleSnapshot,
} from '@better-effect/zf-testkit';

const HEAD = 'd'.repeat(40);
const OLD = 'e'.repeat(40);
const READY = 'a'.repeat(40);
const LOGIN = 'octo';
const PLAN_KEYS =
  'criterion-reworded, naming-handled, naming-handled-none, needs-a-person, none, plan-files-added, plan-ready, question, settled, verified';

function comment(
  id: number,
  body: string,
  url = `https://example.test/${String(id)}`,
): TrackerComment {
  const at = `2026-12-18T10:00:${String(id).padStart(2, '0')}Z`;
  return { id, url, author: LOGIN, createdAt: at, updatedAt: at, body, trusted: true };
}

function review(patch: Partial<TrackerReview>): TrackerReview {
  return {
    id: 11,
    author: LOGIN,
    state: 'CHANGES_REQUESTED',
    commitId: OLD,
    body: '',
    submittedAt: '2026-12-18T10:00:00Z',
    url: 'https://example.test/r',
    trusted: true,
    ...patch,
  };
}

function pullOf(
  reviews: readonly TrackerReview[],
  patch: Partial<PullSnapshot> = {},
): PullSnapshot {
  return {
    number: 7,
    title: 't',
    url: 'https://example.test/pull/7',
    body: `Closes #${String(SAMPLE_ISSUE)}\nRED-SHA: ${READY}`,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha: HEAD,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews,
    reviewComments: [],
    ...patch,
  };
}

const approve = `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${HEAD}`;
const approveRed = `VERDICT: APPROVED\nROUND: 1\nstage=red-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${READY}`;
const testsReady = `RED READY round=1 worker=other model=m1 sha=${READY}`;

interface Setup {
  readonly state: WorkState;
  readonly issue?: readonly TrackerComment[];
  readonly pull?: readonly TrackerComment[];
  readonly reviews?: readonly TrackerReview[];
  readonly labels?: readonly string[];
  readonly before?: readonly ResultEffect[];
  readonly body?: string;
  readonly review?: CheckExtras['review'];
}

const CLEAN: CheckExtras['review'] = { kind: 'read', unresolvedThreads: 0, decision: '' };

const EMPTY: Required<Pick<Setup, 'issue' | 'pull' | 'reviews' | 'labels' | 'before' | 'body'>> =
  Object.freeze({ issue: [], pull: [], reviews: [], labels: [], before: [], body: '' });

function verdictOf(given: Setup, effect: ResultEffect): Refusal | undefined {
  const setup = { ...EMPTY, ...given };
  const snapshot = sampleSnapshot({
    issueComments: setup.issue,
    pullComments: setup.pull,
    pull: pullOf(setup.reviews),
  });
  const markers = itemMarkersOf(snapshot);
  const facts: CheckFacts = {
    state: setup.state,
    issue: SAMPLE_ISSUE,
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    vendor: 'claude',
    runId: SAMPLE_RUN,
    pushedHead: undefined,
    remoteHead: undefined,
    runCommits: [],
    unpushed: false,
    mainSha: SAMPLE_SHA,
    scratchBases: [],
    prHead: HEAD,
    prBody: snapshot.pull?.body,
    prDraft: false,
    labels: setup.labels,
    markers,
    independence: 'cross-vendor',
    grantUrl: undefined,
    authorModel: 'm1',
  };
  const g: Gathered = { snapshot, facts, markers };
  const env: CheckEnv = {
    index: setup.before.length,
    state: setup.state,
    g,
    body: setup.body,
    before: setup.before,
    table: tableOf(),
    extras: {
      openTitles: [],
      remoteHasBranch: true,
      branchPull: undefined,
      prsOpened: 0,
      maxPrs: null,
      hadIntent: false,
      login: LOGIN,
      review: Object.hasOwn(given, 'review') ? setup.review : CLEAN,
    },
  };
  return checkEffect(effect, env);
}

const dismiss: ResultEffect = { kind: 'dismiss-review', review: 11, message: 'old commit' };
const verdictComment: ResultEffect = {
  kind: 'comment',
  on: 'pr',
  marker: 'verdict-approved',
  bodyFile: 'bodies/0.md',
};

describe('review-2 effect checks: unit tests generated from this BDD description: Given a dismiss-review, a queue-pr, a RED-SHA edit or a granted review, When the effect is checked on the facts of the item, Then only an old request-changes review of the shared login after an approving verdict is dismissed, a PR that waits on a person is not queued, the RED-SHA line needs an approving red-review verdict, and a granted review finds its grant link', () => {
  it('[RCK-01] M4: a request-changes review of an older commit of the shared login is dismissed after an approving verdict', () => {
    const setup: Setup = {
      state: 'code-review',
      pull: [comment(1, approve)],
      reviews: [review({})],
    };
    expect(verdictOf(setup, dismiss)).toBeUndefined();
  });

  it('[RCK-02] M4: a request-changes review of the head commit is never dismissed', () => {
    const setup: Setup = {
      state: 'code-review',
      pull: [comment(1, approve)],
      reviews: [review({ commitId: HEAD })],
    };
    expect(verdictOf(setup, dismiss)?.why).toContain('head commit');
  });

  it('[RCK-03] M4: an approving or commenting review, a review of another login and an unknown review are not dismissed', () => {
    const base: Setup = { state: 'code-review', pull: [comment(1, approve)] };
    expect(
      verdictOf({ ...base, reviews: [review({ state: 'APPROVED' })] }, dismiss)?.why,
    ).toContain('request-changes');
    expect(
      verdictOf({ ...base, reviews: [review({ author: 'a-person' })] }, dismiss)?.why,
    ).toContain('shared login');
    expect(verdictOf({ ...base, reviews: [] }, dismiss)?.why).toContain('no review of the PR');
  });

  it('[RCK-04] M4: no dismissal without an approving verdict', () => {
    expect(verdictOf({ state: 'code-review', reviews: [review({})] }, dismiss)?.why).toContain(
      'after an approving verdict',
    );
  });

  it('[RCK-04B] a comment with the marker none and an unmarked body is accepted, one with a marker line is refused', () => {
    const none: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'none',
      bodyFile: 'bodies/0.md',
    };
    expect(verdictOf({ state: 'plan', body: 'The answer to the finding.' }, none)).toBeUndefined();
    expect(verdictOf({ state: 'plan', body: 'VERDICT: APPROVED\nROUND: 1' }, none)).toBeDefined();
  });

  it('[RCK-05] m7: queue-pr is refused while wait:owner is on the issue', () => {
    const setup: Setup = {
      state: 'merge',
      pull: [comment(1, approve)],
      labels: ['wait:owner'],
    };
    expect(verdictOf(setup, { kind: 'queue-pr' })?.why).toContain('waits on a person');
    expect(verdictOf({ ...setup, labels: [] }, { kind: 'queue-pr' })).toBeUndefined();
  });

  it('[RCK-05B] queue-pr with no open review thread and no standing request-changes decision is allowed (valid)', () => {
    const setup: Setup = {
      state: 'merge',
      pull: [comment(1, approve)],
      review: { kind: 'read', unresolvedThreads: 0, decision: 'APPROVED' },
    };
    expect(verdictOf(setup, { kind: 'queue-pr' })).toBeUndefined();
  });

  it('[RCK-05C] queue-pr is refused with the count of the unresolved review threads (invalid)', () => {
    const base: Setup = { state: 'merge', pull: [comment(1, approve)] };
    expect(
      verdictOf(
        { ...base, review: { kind: 'read', unresolvedThreads: 2, decision: '' } },
        { kind: 'queue-pr' },
      )?.why,
    ).toBe('the PR has 2 unresolved review threads');
    expect(
      verdictOf(
        { ...base, review: { kind: 'read', unresolvedThreads: 1, decision: '' } },
        { kind: 'queue-pr' },
      )?.why,
    ).toBe('the PR has 1 unresolved review thread');
  });

  it('[RCK-05D] queue-pr is refused while a request-changes review stands (invalid)', () => {
    const setup: Setup = {
      state: 'merge',
      pull: [comment(1, approve)],
      review: { kind: 'read', unresolvedThreads: 0, decision: 'CHANGES_REQUESTED' },
    };
    expect(verdictOf(setup, { kind: 'queue-pr' })?.why).toBe(
      'the review decision of the PR is CHANGES_REQUESTED',
    );
  });

  it('[RCK-05E] queue-pr is refused with the reason when the review read failed, and when it was not made (exceptional)', () => {
    const base: Setup = { state: 'merge', pull: [comment(1, approve)] };
    expect(
      verdictOf(
        { ...base, review: { kind: 'unread', why: 'gh api graphql: HTTP 502' } },
        { kind: 'queue-pr' },
      )?.why,
    ).toBe('the review state of the PR was not read: gh api graphql: HTTP 502');
    expect(verdictOf({ ...base, review: undefined }, { kind: 'queue-pr' })?.why).toBe(
      'the review state of the PR was not read: the item has no pull request',
    );
  });

  it('[RCK-14] [regression] queue-pr is refused until a code review approves the head itself', () => {
    const approveOld = approve.replace(HEAD, OLD);
    const approveRedHead = approveRed.replace(READY, HEAD);
    const whyOf = (pull: readonly TrackerComment[]): string | undefined =>
      verdictOf({ state: 'merge', pull }, { kind: 'queue-pr' })?.why;
    const refused = 'the head is not the approved sha';
    expect(whyOf([comment(1, approveOld)])).toBe(refused);
    expect(whyOf([comment(1, approveRedHead)])).toBe(refused);
    expect(whyOf([])).toBe(refused);
    expect(whyOf([comment(1, approveOld), comment(2, approve)])).toBeUndefined();
  });

  it('[RCK-06] m6: a RED-SHA edit in red review with no approving verdict is refused', () => {
    const setup: Setup = {
      state: 'red-review',
      issue: [comment(1, testsReady)],
      body: `Closes #${String(SAMPLE_ISSUE)}\nRED-SHA: ${READY}`,
    };
    expect(verdictOf(setup, { kind: 'edit-pr-body', bodyFile: 'bodies/0.md' })?.why).toContain(
      'approving red-review verdict',
    );
  });

  it('[RCK-07] m6: a RED-SHA edit passes after the verdict of the same result, and after an earlier approving verdict on that sha', () => {
    const edit: ResultEffect = { kind: 'edit-pr-body', bodyFile: 'bodies/1.md' };
    const body = `Closes #${String(SAMPLE_ISSUE)}\nRED-SHA: ${READY}`;
    const same: Setup = {
      state: 'red-review',
      issue: [comment(1, testsReady)],
      before: [{ ...verdictComment }],
      body,
    };
    expect(verdictOf(same, edit)).toBeUndefined();
    const earlier: Setup = {
      state: 'red-review',
      issue: [comment(1, testsReady)],
      pull: [comment(2, approveRed)],
      body,
    };
    expect(verdictOf(earlier, edit)).toBeUndefined();
  });

  it('[RCK-08] m8: a granted review finds the link of the newest grant of its reviewer, stage and head', () => {
    const grant = `REVIEW GRANT stage=code-review head=${HEAD} reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} by=a-person`;
    const snapshot = sampleSnapshot({
      issueComments: [comment(1, grant, 'https://example.test/grant-1')],
      pullComments: [comment(2, grant, 'https://example.test/grant-2')],
    });
    const input = { stage: 'code-review', agentId: SAMPLE_AGENT, head: HEAD };
    expect(grantLinkOf(snapshot, input)).toBe('https://example.test/grant-2');
    expect(grantLinkOf(snapshot, { ...input, head: OLD })).toBeUndefined();
    expect(grantLinkOf(snapshot, { ...input, agentId: 'someone-else' })).toBeUndefined();
    expect(grantLinkOf(snapshot, { ...input, stage: 'plan-review' })).toBeUndefined();
  });

  it('[RCK-09] m8: a plan-review grant does not name a head', () => {
    const grant = `REVIEW GRANT stage=plan-review head=plan-r1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} by=a-person`;
    const snapshot = sampleSnapshot({ issueComments: [comment(1, grant)] });
    expect(
      grantLinkOf(snapshot, { stage: 'plan-review', agentId: SAMPLE_AGENT, head: undefined }),
    ).toBe('https://example.test/1');
  });
  it('[RCK-10] a marker field that holds the first line of a marker is refused with the key of that line and the keys of the state', () => {
    const line = 'SETTLED by DL-27: answer-plan-findings.';
    const text: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: line,
      bodyFile: 'bodies/0.md',
    };
    expect(verdictOf({ state: 'plan', body: line }, text)).toStrictEqual({
      why: `SETTLED by DL-27: answer-plan-findings. is no marker, it is the first line of settled; use one of: ${PLAN_KEYS}`,
      invalid: false,
      fail: undefined,
    });
  });

  it('[RCK-11] a marker field with a word that is no key is refused with the keys of the state', () => {
    const word: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'answer-plan-findings',
      bodyFile: 'bodies/0.md',
    };
    expect(verdictOf({ state: 'plan', body: 'An answer.' }, word)).toStrictEqual({
      why: `answer-plan-findings is no marker; use one of: ${PLAN_KEYS}`,
      invalid: false,
      fail: undefined,
    });
  });

  it('[RCK-12] a key of another state is refused with the keys of this state', () => {
    const other: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'tests-ready',
      bodyFile: 'bodies/0.md',
    };
    expect(verdictOf({ state: 'plan', body: 'RED READY' }, other)).toStrictEqual({
      why: `tests-ready is no event of plan; use one of: ${PLAN_KEYS}`,
      invalid: false,
      fail: undefined,
    });
  });

  it('[RCK-13] the key settled with a body that starts with its marker line is accepted in plan', () => {
    const settled: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'settled',
      bodyFile: 'bodies/0.md',
    };
    const body = 'SETTLED by DL-27: answer-plan-findings.\nThe rule settles the helper.';
    expect(verdictOf({ state: 'plan', body }, settled)).toBeUndefined();
  });
});
