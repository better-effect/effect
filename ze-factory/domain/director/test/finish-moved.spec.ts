import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const READY: TrackerComment = {
  id: 11,
  url: 'u11',
  author: 'octo',
  createdAt: '2026-12-18T10:01:00Z',
  updatedAt: '2026-12-18T10:01:00Z',
  body: `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`,
  trusted: true,
};
const repairSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff-swap-repair',
};
const note: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};

function seedOf(effects: readonly ResultEffect[]): FinishSeed {
  return {
    state: 'plan',
    effects,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    comments: [READY],
  };
}

function failOutage(bench: FinishBench): void {
  for (let attempt = 0; attempt < 3; attempt += 1) bench.tracker.failNext('postComment', 'outage');
}

function denyComment(bench: FinishBench): void {
  bench.tracker.failNext('postComment', 'permission-denied');
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/0.md': 'a note' });
  return bench;
}

describe('finish moved: unit tests generated from this BDD description: Given a result whose swap is done and whose next effect is denied by the tracker, When the finish ends the run, Then the ending is moved, so the item gets no cooldown for a label that moved (MOV-01); Given a denial before the swap, Then the ending is not moved (MOV-02); Given an outage that uses up the budget, Then the run is paused for a resume and gets no cooldown (MOV-03)', () => {
  it('[MOV-01] a denied comment after a done swap ends blocked with no cooldown, as a moved run (exceptional)', async () => {
    const bench = await started(seedOf([repairSwap, note]));
    denyComment(bench);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    expect(bench.cell.get().cooldowns).toStrictEqual([]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:plan-review');
  });

  it('[MOV-02] a denied comment before the swap keeps the ending not moved (valid)', async () => {
    const bench = await started(seedOf([note, repairSwap]));
    denyComment(bench);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    expect(bench.cell.get().cooldowns).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:plan');
  });

  it('[MOV-03] an outage on the comment after a done swap pauses the run with no cooldown for a resume (exceptional)', async () => {
    const bench = await started(seedOf([repairSwap, note]));
    failOutage(bench);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'paused' } });
    expect(bench.cell.get().cooldowns).toStrictEqual([]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('stage:plan-review');
  });
});
