import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { ResultEffect, TrackerError } from '@better-effect/zf-model';
import { claimComment } from '@better-effect/zf-effects/testkit';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const READY_BODY = 'bodies/0.md';
const ISSUE_BODY = 'bodies/1.md';
const OTHER_RUN = 'mbp-other@20261218T104000Z';
const EFFECTS: readonly ResultEffect[] = [
  {
    kind: 'file-issue',
    id: 'f1',
    title: 'A follow-up',
    bodyFile: ISSUE_BODY,
    labels: ['scope:tools'],
    parent: SAMPLE_ISSUE,
  },
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: READY_BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const SEED: FinishSeed = {
  state: 'plan',
  effects: EFFECTS,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
};

async function started(): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, {
    [READY_BODY]: `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`,
    [ISSUE_BODY]: 'The follow-up body.',
  });
  return bench;
}

function dyingAtLink(bench: FinishBench): FinishBench {
  let armed = true;
  const { tracker } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      tracker: {
        ...tracker,
        addSubIssue: (parent, child) =>
          op<{ errors: TrackerError }>('dying-link')(async (ctx) => {
            const dies = armed;
            armed = false;
            if (dies) panic(new Error('the director died'));
            await ctx.use(tracker.addSubIssue(parent, child));
          }),
      },
    },
  };
}

function countOf(bench: FinishBench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

describe('finish after a stop before the parent link: unit tests generated from this BDD description: Given a director that dies after the done line of a file-issue and before its parent link, When the next finish starts, Then it links the saved child after it read that the run still owns the item, also when the finish only releases, files no second issue, and writes no link when another run holds the item, when the finish says that the ownership is lost or when the owner is unknown', () => {
  it('[FLR-01] the next finish links the child once and hands off (exceptional)', async () => {
    const bench = dyingAtLink(await started());
    await runFinish(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(0);
    expect(bench.cell.get().slots[0]?.run?.effectsDone).toBe(1);
    await runFinish(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(countOf(bench, 'swapLabel')).toBe(1);
  });

  it('[FLR-02] a run that lost its item links nothing and writes no more effects (invalid)', async () => {
    const bench = dyingAtLink(await started());
    await runFinish(bench);
    bench.tracker.addComment(SAMPLE_ISSUE, claimComment(990_000, OTHER_RUN));
    await runFinish(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(0);
    expect(countOf(bench, 'fileIssue')).toBe(1);
    expect(countOf(bench, 'swapLabel')).toBe(0);
  });

  it('[FLR-04] a finish that says that the ownership is lost links nothing (invalid)', async () => {
    const bench = dyingAtLink(await started());
    await runFinish(bench);
    await runFinish(bench, { from: 'release', outcome: 'ownership-lost' });
    expect(countOf(bench, 'addSubIssue')).toBe(0);
  });

  it('[FLR-05] a finish whose owner reads all fail links nothing (exceptional)', async () => {
    const bench = dyingAtLink(await started());
    await runFinish(bench);
    for (let each = 0; each < 40; each += 1) bench.tracker.failNext('comments', 'outage');
    await runFinish(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(0);
  });

  it('[FLR-06] a finish that only stops the run links the child before the release (valid)', async () => {
    const bench = dyingAtLink(await started());
    await runFinish(bench);
    await runFinish(bench, { from: 'release', outcome: 'stopped' });
    const order = bench.tracker.calls.map((call) => call.method);
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(order.indexOf('addSubIssue')).toBeLessThan(order.lastIndexOf('deleteRef'));
  });

  it('[FLR-07] a good proof of the beat skips the owner gate, but the link still reads the owner fresh: it is made for the own run and not for the item of another run (valid, invalid)', async () => {
    for (const taken of [false, true]) {
      const bench = dyingAtLink(await started());
      await runFinish(bench);
      if (taken) bench.tracker.addComment(SAMPLE_ISSUE, claimComment(990_000, OTHER_RUN));
      const now = bench.deps.clock.now();
      const beat = bench.deps.beatOf(bench.input.slot);
      if (beat === undefined) return panic(new Error('no beat'));
      const sound: typeof beat = {
        ...beat,
        proof: () => ({ at: now, leaseEnd: now + 1_800_000 }),
        standing: () => 'sound',
      };
      await runFinish({ ...bench, deps: { ...bench.deps, beatOf: () => sound } });
      expect(countOf(bench, 'addSubIssue')).toBe(taken ? 0 : 1);
    }
  });

  it('[FLR-03] a finish with no stop links once (valid)', async () => {
    const bench = await started();
    await runFinish(bench);
    expect(countOf(bench, 'addSubIssue')).toBe(1);
    expect(countOf(bench, 'swapLabel')).toBe(1);
  });
});
