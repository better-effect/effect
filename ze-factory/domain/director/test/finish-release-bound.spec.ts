import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { patchSlot } from '@better-effect/zf-state';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const LAPSED = '2026-12-18T09:00:00Z';
const BOUND = '2027-01-01T00:00:00Z';
const LIVE = '2999-01-01T00:00:00Z';

function seedOf(leaseUntil: string): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    run: { leaseUntil },
  };
}

async function started(leaseUntil: string): Promise<FinishBench> {
  const seed = seedOf(leaseUntil);
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  bench.tracker.failNext('comments', 'unrecognized');
  bench.tracker.failNext('comments', 'unrecognized');
  bench.tracker.failNext('comments', 'unrecognized');
  bench.tracker.failNext('comments', 'unrecognized');
  bench.tracker.failNext('comments', 'unrecognized');
  bench.tracker.failNext('comments', 'unrecognized');
  return bench;
}

function released(bench: FinishBench): number {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .filter((comment) => comment.body.startsWith('RELEASED')).length;
}

function boundEvents(bench: FinishBench): readonly unknown[] {
  return bench.log.events
    .filter((event) => event.event === 'release-unknown-bound')
    .map((event) => event.detail);
}

describe('bound of a release whose owner read stays unknown: unit tests generated from this BDD description: Given a run that ends and a tracker whose owner read keeps failing with a class that is not outage or rate-limited, When the lease from the last verified beat is still live, Then the finish waits, writes nothing, ends nothing and logs no bound event (RLB-01); When the lease has lapsed, Then the run ends failed with release-unknown and no tracker write, and the event release-unknown-bound names the lease (RLB-02); When a stop now is under way, Then the run ends at once the same way (RLB-03); When the owner read works, Then the claim is released as before (RLB-04); When a write of the release is refused for good, Then the beat goes on and the bound stays at the first lease (RLB-05)', () => {
  it('[RLB-01] an unknown owner inside the lease gives wait, writes nothing and keeps the run (invalid)', async () => {
    const bench = await started(LIVE);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'wait' });
    expect(released(bench)).toBe(0);
    expect(boundEvents(bench)).toStrictEqual([]);
    expect(bench.cell.get().slots[0]?.run).not.toBeNull();
  });

  it('[RLB-02] an unknown owner past the lease ends the run failed with release-unknown, no release write and one bound event (exceptional)', async () => {
    const bench = await started(LAPSED);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(released(bench)).toBe(0);
    expect(boundEvents(bench)).toStrictEqual([{ leaseUntil: LAPSED }]);
    expect(
      bench.log.events.filter((event) => event.event === 'run-ended').map((event) => event.detail),
    ).toMatchObject([{ outcome: 'failed' }]);
  });

  it('[RLB-03] an unknown owner inside the lease during a stop now ends the run at once (exceptional)', async () => {
    const bench = await started(LIVE);
    const end = await runFinish(bench, { stopping: 'now' });
    expect(end).toMatchObject({ kind: 'finished' });
    expect(released(bench)).toBe(0);
    expect(boundEvents(bench)).toStrictEqual([{ leaseUntil: LIVE }]);
  });

  it('[RLB-04] a readable owner is released inside the lease as before (valid)', async () => {
    const seed = seedOf(LIVE);
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(released(bench)).toBe(1);
    expect(boundEvents(bench)).toStrictEqual([]);
  });

  it('[RLB-05] a release that the tracker refuses for good waits with the beat on, and a renewed lease does not move the bound (exceptional)', async () => {
    const seed = seedOf(BOUND);
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const refuse = (): void => {
      bench.tracker.failNext('deleteRef', 'permission-denied');
    };
    refuse();
    expect(await runFinish(bench)).toMatchObject({ kind: 'wait' });
    expect(bench.beatLog).not.toContain('stop');
    await run(
      patchSlot(bench.cell, bench.input.slot, (slot) =>
        slot.run === null ? slot : { ...slot, run: { ...slot.run, leaseUntil: LIVE } },
      ),
    );
    refuse();
    expect(await runFinish(bench)).toMatchObject({ kind: 'wait' });
    refuse();
    const clock = { ...bench.deps.clock, now: () => Date.parse(BOUND) };
    const end = await run(
      finishRun(
        { ...bench.deps, clock },
        { slot: bench.input.slot, from: 'result', stopping: 'none' },
      ),
    );
    expect(end).toMatchObject({ kind: 'ok', value: { kind: 'finished' } });
    expect(boundEvents(bench)).toStrictEqual([{ leaseUntil: BOUND }]);
    expect(released(bench)).toBe(0);
  });
});
