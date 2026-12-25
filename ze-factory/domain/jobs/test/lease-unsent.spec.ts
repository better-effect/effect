import { describe, expect, it } from '@rstest/core';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { SAMPLE_SHA } from '@better-effect/zf-testkit';
import { beatLease } from '../src/job-beat.ts';
import { LEASE_BEAT_MS, STANDBY_CHECK_MS, jobRef, slotMemory } from '../src/job-lease.ts';
import { takeLease } from '../src/job-take.ts';
import { jobNode, jobSlot, jobWorld, value } from '../src/testkit/job-rig.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';

const REF = jobRef('sweep');

function failing(refused: TrackerError['refused']): Op<never, TrackerError> {
  const error = new TrackerError({
    message: 'write lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    refused,
  });
  return async () => Promise.resolve({ kind: 'failure', error });
}

function sweepNode(): JobNode {
  return jobNode(jobWorld(), jobSlot('sweep'));
}

function portsWith(node: JobNode, patch: Partial<JobNode['ports']['tracker']>): JobNode['ports'] {
  return { ...node.ports, tracker: { ...node.ports.tracker, ...patch } };
}

function inputOf(node: JobNode) {
  return { self: node.self, memory: node.memory, now: node.world.clock.now(), force: true };
}

describe('job lease calls that were never sent: unit tests generated from this BDD description: Given a job slot whose write the lane refuses before it is sent, When the refused call is the delete of a busy ref, Then no delete is remembered (LUN-01); When it is the edit of a beat, Then the backoff does not grow, and a refusal of GitHub grows it (LUN-02); When it is the create of a missing ref, Then the ref check is not remembered and the next beat makes the ref (LUN-03); When it is a read before the beat or the marker on a new log, Then the backoff does not grow (LUN-04)', () => {
  it('[LUN-01] a refused delete of a busy ref is not remembered as done, a sent one is (valid, exceptional)', async () => {
    const node = sweepNode();
    await value(node.world.tracker.createRef(REF, SAMPLE_SHA));
    await value(takeLease(node.ports, inputOf(node)));
    await node.world.clock.advance(STANDBY_CHECK_MS);
    const held = portsWith(node, { deleteRef: () => failing('lane') });
    expect(await value(takeLease(held, inputOf(node)))).toStrictEqual({
      kind: 'standby',
      why: 'ref-busy',
    });
    expect(slotMemory(node.memory, node.self.slot).refDeletedAt).toBeUndefined();
    await node.world.clock.advance(STANDBY_CHECK_MS);
    await value(takeLease(node.ports, inputOf(node)));
    expect(slotMemory(node.memory, node.self.slot).refDeletedAt).toBeDefined();
    expect(node.world.tracker.refs()).toStrictEqual([]);
  });

  it('[LUN-02] a refused edit of a beat grows no backoff, a rate limit of GitHub does (valid, invalid)', async () => {
    for (const [refused, count] of [
      ['lane', 0],
      [undefined, 1],
    ] as const) {
      const node = sweepNode();
      await value(takeLease(node.ports, inputOf(node)));
      await node.world.clock.advance(LEASE_BEAT_MS);
      const held = portsWith(node, { editComment: () => failing(refused) });
      expect(await value(beatLease(held, inputOf(node)))).toStrictEqual({ kind: 'unknown' });
      expect(slotMemory(node.memory, node.self.slot).unknownCount).toBe(count);
    }
  });

  it('[LUN-03] a refused create of a missing ref leaves the ref check open, and the next beat makes the ref (exceptional)', async () => {
    const node = sweepNode();
    await value(takeLease(node.ports, inputOf(node)));
    await value(node.world.tracker.deleteRef(REF));
    await node.world.clock.advance(LEASE_BEAT_MS);
    const held = portsWith(node, { createRef: () => failing('paused') });
    expect(await value(beatLease(held, inputOf(node)))).toMatchObject({ kind: 'held' });
    expect(slotMemory(node.memory, node.self.slot).refCheckedAt).toBeUndefined();
    await node.world.clock.advance(LEASE_BEAT_MS);
    await value(beatLease(node.ports, inputOf(node)));
    expect(node.world.tracker.refs()).toContain(REF);
  });

  it('[LUN-04] a refused read of the log, a refused read of the leases and a refused marker on a new log grow no backoff, and a rate limit of GitHub does (valid, exceptional)', async () => {
    for (const method of ['sweepLog', 'comments', 'postComment'] as const) {
      for (const [refused, count] of [
        ['paused', 0],
        [undefined, 3],
      ] as const) {
        const node = sweepNode();
        await value(takeLease(node.ports, inputOf(node)));
        await node.world.clock.advance(LEASE_BEAT_MS);
        if (method === 'postComment') node.world.openLog = { number: 901 };
        const held = portsWith(node, { [method]: () => failing(refused) });
        for (let each = 0; each < 3; each += 1) {
          node.memory.log = undefined;
          node.memory.reads.clear();
          expect(await value(beatLease(held, inputOf(node)))).toStrictEqual({ kind: 'unknown' });
        }
        expect(slotMemory(node.memory, node.self.slot).unknownCount).toBe(count);
      }
    }
  });
});
