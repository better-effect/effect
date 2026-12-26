import { describe, expect, it } from '@rstest/core';
import { UNKNOWN_RUN_MS, expectedWaitOf, runTimes } from '../src/expected-wait.ts';
import { emptyQueue, enqueue } from '../src/queue-state.ts';
import { JOB_MS, cpuRig, requestOf } from './support/cpu-rig.ts';

describe('the expected wait of a job: unit tests generated from this BDD description: Given run times that were seen, Then the wait of a new job is the time until a lane is free after the jobs before it, and it is 0 with a free lane (HVQ-195), an unknown job counts with a fixed time and a background job does not count (HVQ-196)', () => {
  it('[HVQ-195] the expected wait counts the rest of the running jobs and the jobs before (valid)', async () => {
    const { queue, ask, pass } = cpuRig({});
    const first = ask(requestOf('w-0', { gate: 'red' }));
    await pass(JOB_MS + 1000);
    await first;
    const jobs = Array.from({ length: 4 }, async (_each, at) =>
      ask(requestOf(`w-${String(at + 1)}`, { gate: 'red' })),
    );
    await pass(JOB_MS / 2);
    const waitMs = queue.expectedWaitMs?.({ kind: 'gate', gate: 'red' }) ?? 0;
    expect(Math.abs(waitMs - 1.5 * JOB_MS)).toBeLessThan(5000);
    await pass(5 * JOB_MS, JOB_MS / 4);
    await Promise.all(jobs);
    expect(queue.expectedWaitMs?.({ kind: 'gate', gate: 'red' })).toBe(0);
  });

  it('[HVQ-196] an unknown job counts with a fixed time and a background job does not count (invalid)', () => {
    const times = runTimes();
    const view = {
      group: 'short',
      width: 1,
      startedAt: new Map<number, number>(),
      now: 0,
    } as const;
    const { state: one } = enqueue(emptyQueue(), requestOf('w-1'), 0);
    expect(expectedWaitOf(times, { ...view, state: one })).toBe(UNKNOWN_RUN_MS);
    const { state: idle } = enqueue(emptyQueue(), requestOf('p', { background: true }), 0);
    expect(expectedWaitOf(times, { ...view, state: idle })).toBe(0);
    times.note({ kind: 'gate' }, 1000);
    times.note({ kind: 'gate' }, 2000);
    expect(times.of({ kind: 'gate' })).toBe(1300);
  });
});
