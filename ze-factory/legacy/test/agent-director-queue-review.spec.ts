import { describe, expect, it } from '@rstest/core';
import { runBench, seedBench } from './support/agent-director/effects-bench.ts';
import type { BenchSeed } from './support/agent-director/effects-bench.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_SHA,
} from './support/agent-director/fixtures.ts';
import { claimComment } from './support/agent-director/effects-bench.ts';

const PULL = 7;
const VERDICT = `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;

function approvedPull() {
  return {
    number: PULL,
    title: 't',
    url: `https://github.com/b/e/pull/${String(PULL)}`,
    body: `Closes #${String(SAMPLE_ISSUE)}`,
    draft: false,
    state: 'open' as const,
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha: SAMPLE_SHA,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

function mergeSeed(patch: BenchSeed = {}): BenchSeed {
  return {
    state: 'merge',
    effects: [{ kind: 'queue-pr' }],
    pulls: [approvedPull()],
    comments: [{ ...claimComment(901), body: VERDICT }],
    ...patch,
  };
}

function queued(bench: ReturnType<typeof seedBench>): boolean {
  return bench.tracker.calls.some((call) => call.method === 'queuePull');
}

describe('queue-pr review reads: unit tests generated from this BDD description: Given a merge run that asks for queue-pr on an approved head, When the runner checks the effect, Then it reads the unresolved review threads and the review decision of the PR from the tracker and queues only when no thread is open and no request-changes review stands, and it refuses with a named reason when a read fails', () => {
  it('[QRV-01] queues the PR when no thread is open and the decision is approved (valid)', async () => {
    const bench = seedBench(
      mergeSeed({ threads: { [PULL]: 0 }, decisions: { [PULL]: 'APPROVED' } }),
    );
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(queued(bench)).toBe(true);
    const reads = bench.tracker.calls.map((call) => call.method);
    expect(reads).toContain('unresolvedThreads');
    expect(reads).toContain('reviewDecision');
  });

  it('[QRV-02] refuses with the count when threads are open, and queues nothing (invalid)', async () => {
    const bench = seedBench(mergeSeed({ threads: { [PULL]: 3 } }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'the PR has 3 unresolved review threads',
    });
    expect(queued(bench)).toBe(false);
  });

  it('[QRV-03] refuses while the review decision is CHANGES_REQUESTED (invalid)', async () => {
    const bench = seedBench(mergeSeed({ decisions: { [PULL]: 'CHANGES_REQUESTED' } }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'the review decision of the PR is CHANGES_REQUESTED',
    });
    expect(queued(bench)).toBe(false);
  });

  it('[QRV-04] refuses with the reason when the thread read fails, never counting it as zero (exceptional)', async () => {
    const bench = seedBench(mergeSeed());
    bench.tracker.failNext('unresolvedThreads', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    expect(end.kind === 'refused' ? end.why : '').toContain(
      'the review state of the PR was not read: ',
    );
    expect(queued(bench)).toBe(false);
  });

  it('[QRV-05] refuses with the reason when the decision read fails (exceptional)', async () => {
    const bench = seedBench(mergeSeed());
    bench.tracker.failNext('reviewDecision', 'outage');
    const end = await runBench(bench);
    expect(end.kind === 'refused' ? end.why : '').toContain(
      'the review state of the PR was not read: ',
    );
    expect(queued(bench)).toBe(false);
  });

  it('[QRV-06] reads the review state for queue-pr only', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [{ kind: 'add-label', label: 'wait:owner' }],
    });
    await runBench(bench);
    const reads = bench.tracker.calls.map((call) => call.method);
    expect(reads).not.toContain('unresolvedThreads');
    expect(reads).not.toContain('reviewDecision');
  });
});
