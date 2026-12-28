import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_SHA,
  sampleIssue,
} from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const OTHER_ISSUE = SAMPLE_ISSUE + 1;
const READY_SHA = SAMPLE_SHA;
const ready: TrackerComment = {
  id: 11,
  url: 'u11',
  author: 'octo',
  createdAt: '2026-12-18T10:01:00Z',
  updatedAt: '2026-12-18T10:01:00Z',
  body: `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${READY_SHA}`,
  trusted: true,
};
const approval: TrackerComment = {
  id: 12,
  url: 'u12',
  author: 'octo',
  createdAt: '2026-12-18T10:02:00Z',
  updatedAt: '2026-12-18T10:02:00Z',
  body: `VERDICT: APPROVED\nROUND: 1\nstage=red-review round=1 reviewer=octo/mbp/reviewer-2 model=m2 author-model=m1 independence=cross-vendor sha=${READY_SHA}`,
  trusted: true,
};
const approve: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'green',
  row: 'tests-approve',
};

function seedOf(): FinishSeed {
  return {
    state: 'red',
    effects: [approve],
    comments: [ready],
    otherIssues: [sampleIssue({ number: OTHER_ISSUE })],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
  };
}

describe('finish evidence is scoped to the issue being moved', () => {
  it('[MOI-01] [regression] a trusted approval on another issue does not move this issue, while the same approval here does', async () => {
    const other = finishBench(seedOf());
    other.tracker.addComment(OTHER_ISSUE, approval);
    await prepareFiles(other, seedOf());
    const refused = await runFinish(other);
    expect(refused).toMatchObject({ kind: 'follow-up' });
    expect(other.followUps[0]?.lines.join('\n')).toContain('approving red-review');
    expect(other.tracker.calls.map((call) => call.method)).not.toContain('swapLabel');
    expect(other.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:red');
    expect(other.tracker.labelsOf(OTHER_ISSUE)).toContain('state:plan');

    const ownSeed: FinishSeed = { ...seedOf(), comments: [ready, approval] };
    const own = finishBench(ownSeed);
    await prepareFiles(own, ownSeed);
    const accepted = await runFinish(own);
    expect(accepted).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(own.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:green');
  });
});
