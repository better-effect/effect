import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  PullCheck,
  ResultEffect,
  TrackerComment,
  TrackerReview,
} from '@better-effect/zf-model';
import { repairDependencyGap } from '@better-effect/zf-claims';
import { readBack } from '../src/effect-back.ts';
import { bodySigOf } from '../src/effect-normalize.ts';
import type { WriteJob } from '../src/effect-types.ts';
import { writeEffect } from '../src/effect-write.ts';
import { rig } from '@better-effect/zf-claims/testkit';
import { LOGIN, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import { SAMPLE_ISSUE, SAMPLE_RUN, SAMPLE_SHA, sampleIssue } from '@better-effect/zf-testkit';

const HEAD = 'd'.repeat(40);
const PICK_BODY = `PICK option=a vendor=claude model=m run=${SAMPLE_RUN} order=1 confidence=high: because`;

type GivenCheck = Pick<PullCheck, 'name' | 'status' | 'source'>;

function verdictStatus(state: string): GivenCheck {
  return { name: 'review/verdict', status: state, source: 'status' };
}

function pullOf(checks: readonly GivenCheck[], headSha = HEAD) {
  return {
    number: 7,
    title: 't',
    url: 'https://example.test/pull/7',
    body: '',
    draft: false,
    state: 'open' as const,
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha,
    headRepository: 'octo/repo',
    trusted: true,
    checks: checks.map((check) => ({ ...check, link: '', runId: null })),
    reviews: [],
    reviewComments: [],
  };
}

function jobOf(seed: BenchSeed, effect: ResultEffect, patch: Partial<WriteJob> = {}): WriteJob {
  const bench = seedBench(seed);
  return {
    d: bench.deps,
    i: bench.input,
    index: 0,
    effect,
    body: '',
    refs: { issues: new Map(), urls: new Map() },
    pull: 7,
    prHead: HEAD,
    ...patch,
  };
}

async function back(job: WriteJob) {
  const result = await run(readBack(job));
  return result.kind === 'ok' ? result.value : 'failed';
}

const status = (state: 'success' | 'pending' | 'failure'): ResultEffect => ({
  kind: 'verdict-status',
  state,
  description: `APPROVED round 1 by m`,
});

function pickComment(id: number, body: string, author = LOGIN): TrackerComment {
  return {
    id,
    url: `https://example.test/c/${String(id)}`,
    author,
    createdAt: '2026-12-18T10:00:00Z',
    updatedAt: '2026-12-18T10:00:00Z',
    body,
    trusted: true,
  };
}

const REVIEW_BODY = 'APPROVED round 1';
const REVIEW_FILE = JSON.stringify({ event: 'COMMENT', body: REVIEW_BODY, commit_id: HEAD });

function ownReview(patch: Partial<TrackerReview> = {}): TrackerReview {
  return {
    id: 5,
    author: LOGIN,
    state: 'COMMENTED',
    commitId: HEAD,
    body: REVIEW_BODY,
    submittedAt: '2026-12-18T10:05:00Z',
    url: 'https://example.test/r/5',
    trusted: true,
    ...patch,
  };
}

function reviewJob(reviews: readonly TrackerReview[], file = REVIEW_FILE): WriteJob {
  return jobOf(
    { state: 'code-review', pulls: [{ ...pullOf([]), reviews }] },
    { kind: 'review', file: 'review.json' },
    { body: file, claimAt: '2026-12-18T10:00:00Z' },
  );
}

const cycleOp: Op<'cycle'> = async () => Promise.resolve(ok('cycle' as const));

const PICK: ResultEffect = { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: 'b.md' };

describe('read-backs: unit tests generated from this BDD description: Given a write whose answer was lost, When the effect reads the tracker back, Then a verdict status is found by its state on the head, an own pick comment is found by its run even when the body was changed, and a dependency write tells added, exists or cycle; a review is found by the login, the body, the commit and the time after the claim, and a comment that an earlier effect of the run wrote is never taken as the read-back of a later equal comment', () => {
  it('[ADBK-01] a verdict status of the same state on the same head is found (valid)', async () => {
    const job = jobOf(
      { state: 'code-review', pulls: [pullOf([verdictStatus('success')])] },
      status('success'),
    );
    expect(await back(job)).toStrictEqual({ pull: 7 });
  });

  it('[ADBK-02] a verdict status of another state, on another head, or absent is not found (invalid)', async () => {
    const other = jobOf(
      { state: 'code-review', pulls: [pullOf([verdictStatus('pending')])] },
      status('success'),
    );
    expect(await back(other)).toBeUndefined();
    const moved = jobOf(
      {
        state: 'code-review',
        pulls: [pullOf([verdictStatus('success')], SAMPLE_SHA)],
      },
      status('success'),
    );
    expect(await back(moved)).toBeUndefined();
    const absent = jobOf({ state: 'code-review', pulls: [pullOf([])] }, status('success'));
    expect(await back(absent)).toBeUndefined();
  });

  it('[ADBK-03] a verdict status with no pull of the run is not found and reads nothing (exceptional)', async () => {
    const job = jobOf({ state: 'code-review', pulls: [pullOf([])] }, status('success'), {
      pull: undefined,
    });
    expect(await back(job)).toBeUndefined();
  });

  it('[ADBK-08] a check named review/verdict with no source, or from a job, is not a written verdict status (invalid)', async () => {
    const bare = { name: 'review/verdict', status: 'success' };
    for (const check of [bare, { ...bare, source: 'job' as const }]) {
      const job = jobOf({ state: 'code-review', pulls: [pullOf([check])] }, status('success'));
      expect(await back(job)).toBeUndefined();
    }
  });

  it('[ADBK-04] an own pick comment of this run is found although the stored body differs from the written one (valid)', async () => {
    const job = jobOf(
      { state: 'decide', labels: ['stage:decide'], comments: [pickComment(950, `${PICK_BODY}\n`)] },
      PICK,
      { body: `${PICK_BODY}  ` },
    );
    expect(await back(job)).toMatchObject({ comment: 950 });
  });

  it('[ADBK-05] a pick comment of another run, of another author or older than the claim is not found (invalid)', async () => {
    const otherRun = jobOf(
      {
        state: 'decide',
        labels: ['stage:decide'],
        comments: [pickComment(950, PICK_BODY.replace(SAMPLE_RUN, 'x/y/z@1'))],
      },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(otherRun)).toBeUndefined();
    const stranger = jobOf(
      {
        state: 'decide',
        labels: ['stage:decide'],
        comments: [pickComment(950, PICK_BODY, 'mallory')],
      },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(stranger)).toBeUndefined();
    const old = jobOf(
      { state: 'decide', labels: ['stage:decide'], comments: [pickComment(100, PICK_BODY)] },
      PICK,
      { body: PICK_BODY },
    );
    expect(await back(old)).toBeUndefined();
  });

  it('[ADBK-06] an add-dependency effect of a circular dependency fails with invalid-transition and is not retried as a write (invalid)', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'] });
    const cyclic = {
      ...bench.deps,
      tracker: { ...bench.deps.tracker, addDependency: () => cycleOp },
    };
    const job: WriteJob = {
      d: cyclic,
      i: bench.input,
      index: 0,
      effect: { kind: 'add-dependency', blocker: 4000 },
      body: '',
      refs: { issues: new Map(), urls: new Map() },
      pull: undefined,
      prHead: undefined,
    };
    const result = await run(writeEffect(job));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toContain('circular');
  });

  it('[ADBK-07] a Depends on line that would make a cycle is left out and the claim check says none, so the item is not blocked (exceptional)', async () => {
    const r = rig({
      issues: [sampleIssue({ number: 9, labels: ['stage:red'] })],
    });
    const cyclic = {
      ...r.ports,
      tracker: {
        ...r.ports.tracker,
        addDependency: () => cycleOp,
      },
    };
    const answer = await run(repairDependencyGap(cyclic, 7, 'Depends on #9', []));
    expect(answer).toStrictEqual({ kind: 'ok', value: 'none' });
  });

  it('[RBK-01] a review of the login with the same body and commit after the claim is found, so a lost answer posts no second review (valid)', async () => {
    const job = reviewJob([ownReview()]);
    expect(await back(job)).toStrictEqual({ pull: 7 });
  });

  it('[RBK-02] a review of another login, of another commit, with another body or from before the claim is not found (invalid)', async () => {
    expect(await back(reviewJob([ownReview({ author: 'mallory' })]))).toBeUndefined();
    expect(await back(reviewJob([ownReview({ commitId: SAMPLE_SHA })]))).toBeUndefined();
    expect(await back(reviewJob([ownReview({ body: 'other' })]))).toBeUndefined();
    expect(
      await back(reviewJob([ownReview({ submittedAt: '2026-12-18T09:00:00Z' })])),
    ).toBeUndefined();
  });

  it('[RBK-03] a review file that is not JSON, or has no body, is not found (exceptional)', async () => {
    expect(await back(reviewJob([ownReview()], '{broken'))).toBeUndefined();
    expect(
      await back(reviewJob([ownReview()], JSON.stringify({ event: 'COMMENT' }))),
    ).toBeUndefined();
  });

  it('[DUP-01] two equal comments in one list and a lost answer on the second: the read-back does not take the comment that an earlier effect wrote (exceptional)', async () => {
    const first = pickComment(950, 'the same text');
    const job = jobOf(
      { state: 'plan', labels: ['stage:plan'], comments: [first] },
      { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' },
      {
        body: 'the same text',
        index: 1,
        refs: { issues: new Map(), urls: new Map([[0, first.url]]) },
      },
    );
    expect(await back(job)).toBeUndefined();
  });

  it('[DUP-02] one comment with a lost answer is found once (valid)', async () => {
    const only = pickComment(950, 'the same text');
    const job = jobOf(
      { state: 'plan', labels: ['stage:plan'], comments: [only] },
      { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' },
      { body: 'the same text' },
    );
    expect(await back(job)).toMatchObject({ comment: 950, url: only.url });
  });
});

const FILE_ISSUE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: 'b.md',
  labels: [],
  parent: SAMPLE_ISSUE,
};
const MADE_NUMBER = 77;
const MADE_ISSUE = sampleIssue({
  number: MADE_NUMBER,
  title: 'A follow-up',
  createdAt: '2026-12-18T10:00:00Z',
});

describe('file-issue read-back: unit tests generated from this BDD description: Given a file-issue whose answer was lost, When the runner reads back, Then the issue that the login created since the claim and that has the exact title and the written or signed body is the read-back (FIR-05), even when the search does not list it yet (FIR-01), an issue with the same title by another login is not (FIR-02), and a write that landed with a lost answer is never filed twice (FIR-03)', () => {
  it('[FIR-01] an issue of the login with the exact title, created after the claim, is found with no search hit (exceptional)', async () => {
    const job = jobOf(
      { state: 'plan', otherIssues: [MADE_ISSUE], authors: { [MADE_NUMBER]: LOGIN } },
      FILE_ISSUE,
      { claimAt: '2026-12-18T09:59:00Z', body: MADE_ISSUE.body },
    );
    expect(await back(job)).toStrictEqual({ issue: MADE_NUMBER, key: 'f1' });
  });

  it('[FIR-02] an issue with the same title by another login, one made before the claim and one with another title are not the read-back (invalid)', async () => {
    const other = (patch: Parameters<typeof sampleIssue>[0], author: string) =>
      jobOf(
        {
          state: 'plan',
          otherIssues: [
            sampleIssue({
              number: MADE_NUMBER,
              title: 'A follow-up',
              createdAt: '2026-12-18T10:00:00Z',
              ...patch,
            }),
          ],
          authors: { [MADE_NUMBER]: author },
        },
        FILE_ISSUE,
        {
          claimAt: '2026-12-18T09:59:00Z',
        },
      );
    expect(await back(other({}, 'someone-else'))).toBeUndefined();
    expect(await back(other({ createdAt: '2026-12-18T09:00:00Z' }, LOGIN))).toBeUndefined();
    expect(await back(other({ title: 'Another title' }, LOGIN))).toBeUndefined();
  });

  it('[FIR-03] a file-issue that landed with a lost answer is filed once and the effect is done (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [FILE_ISSUE] });
    bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    const end = await runBench(bench, { 'b.md': 'The follow-up body.' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.tracker.calls.filter((call) => call.method === 'fileIssue')).toHaveLength(1);
  });

  it('[FIR-04] a file-issue whose title an issue of the login made since the claim already holds is refused before the write (invalid)', async () => {
    const bench = seedBench({
      state: 'plan',
      labels: ['stage:plan'],
      effects: [FILE_ISSUE],
      otherIssues: [MADE_ISSUE],
      authors: { [MADE_NUMBER]: LOGIN },
    });
    const end = await runBench(bench, { 'b.md': 'The follow-up body.' });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'an open issue has the title A follow-up',
    });
    expect(bench.tracker.calls.filter((call) => call.method === 'fileIssue')).toHaveLength(0);
  });

  it('[FIR-05] an issue of the login with the exact title and another body is not the read-back, and the same body or a signed body is (invalid)', async () => {
    const issueWith = (body: string, signed?: readonly string[]) =>
      jobOf(
        {
          state: 'plan',
          otherIssues: [sampleIssue({ ...MADE_ISSUE, body })],
          authors: { [MADE_NUMBER]: LOGIN },
        },
        FILE_ISSUE,
        {
          claimAt: '2026-12-18T09:59:00Z',
          body: 'The follow-up body.',
          ...(signed === undefined ? {} : { signed }),
        },
      );
    expect(await back(issueWith('A body of another slot.'))).toBeUndefined();
    expect(await back(issueWith('The follow-up body.'))).toStrictEqual({
      issue: MADE_NUMBER,
      key: 'f1',
    });
    expect(await back(issueWith('The model body.', [bodySigOf('The model body.')]))).toStrictEqual({
      issue: MADE_NUMBER,
      key: 'f1',
    });
  });
});
