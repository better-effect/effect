import { describe, expect, it } from '@rstest/core';
import { emptyQueue, enqueue, withAged } from '../src/queue-state.ts';
import { POLL_MS, cpuRig, requestOf } from './support/cpu-rig.ts';

const SHORT_MS = 4000;

describe('the age of background work: unit tests generated from this BDD description: Given background work, When session work keeps coming, Then the background job starts after its age and not before (HVQ-193), and with no age key no job gets the mark of its age, and session work never gets it (HVQ-194)', () => {
  it('[HVQ-193] a background job waits for the session work, but not longer than its age (valid)', async () => {
    const { ask, pass, started } = cpuRig({ backgroundAgeMs: 5 * SHORT_MS });
    const jobs = [ask(requestOf('w-0'), SHORT_MS), ask(requestOf('w-1'), SHORT_MS)];
    await pass(POLL_MS);
    jobs.push(ask(requestOf('pool', { background: true }), SHORT_MS));
    for (let at = 2; at < 16; at += 1) jobs.push(ask(requestOf(`w-${String(at)}`), SHORT_MS));
    await pass(4 * SHORT_MS);
    expect(started()).not.toContain('pool');
    await pass(3 * SHORT_MS);
    expect(started()).toContain('pool');
    expect(started().length).toBeLessThan(jobs.length);
    await pass(4 * SHORT_MS);
    await Promise.all(jobs);
  });

  it('[HVQ-194] with no age key a job never gets the mark of its age (exceptional)', () => {
    const request = requestOf('pool', { background: true });
    const { state } = enqueue(emptyQueue(), request, 0);
    expect(withAged(state, 10, 20)).toBe(state);
    expect(withAged(state, 20, 20).waiting[0]?.aged).toBe(true);
    const { state: session } = enqueue(emptyQueue(), requestOf('w-1'), 0);
    expect(withAged(session, 1e9, 20)).toBe(session);
    expect('agesBackground' in emptyQueue()).toBe(false);
  });
});
