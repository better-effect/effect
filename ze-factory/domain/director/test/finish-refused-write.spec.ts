import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const FILE_ISSUE: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: 'bodies/0.md',
  labels: ['priority:P2', 'scope:ai-sdlc'],
  parent: SAMPLE_ISSUE,
};
const NOTE: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};

function seedOf(effects: readonly ResultEffect[]): FinishSeed {
  return {
    state: 'plan',
    effects,
    result: { outcome: 'handed-off', releaseReason: 'waiting' },
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/0.md': 'a note' });
  return bench;
}

function endedOf(bench: FinishBench): Readonly<Record<string, unknown>> | undefined {
  return bench.log.events.findLast((event) => event.event === 'run-ended')?.detail;
}

describe('finish of a refused write: unit tests generated from this BDD description: Given a result whose file-issue the tracker refuses for good, When the finish ends the effects, Then the model gets a follow-up of the kind refused that carries the text of the tracker (FRW-01); Given a write that the tracker keeps failing, Then the run-ended event carries the first line of the tracker error as its reason (FRW-02), and an ending with no tracker failure keeps a reason of null (FRW-03)', () => {
  it('[FRW-01] a file-issue that the tracker refuses is a refused follow-up with the tracker text and no effect done (valid)', async () => {
    const bench = await started(seedOf([FILE_ISSUE]));
    bench.tracker.failNext('fileIssue', 'invalid-transition');
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
    const line = bench.followUps[0]?.lines[0] ?? '';
    expect(line).toContain('effect 0 (file-issue) was refused');
    expect(line).toContain('fake fileIssue failed: invalid-transition');
  });

  it('[FRW-02] a write that stays failed pauses the run for a resume and its run-ended event carries the first line of the tracker error (exceptional)', async () => {
    const bench = await started(seedOf([NOTE]));
    for (let n = 0; n < 4; n += 1) bench.tracker.failNext('postComment', 'outage');
    expect(await runFinish(bench)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'paused' },
    });
    expect(endedOf(bench)?.['cause']).toBe('outage');
    expect(endedOf(bench)?.['reason']).toBe('fake postComment failed: outage');
  });

  it('[FRW-03] a run that ends with no tracker failure has a reason of null (valid)', async () => {
    const bench = await started(seedOf([NOTE]));
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(endedOf(bench)?.['reason']).toBeNull();
  });
});
