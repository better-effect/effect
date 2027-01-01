import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_SWEEP_LOG } from '@better-effect/zf-testkit';
import { beatLease, releaseLease, stillHeld } from '../src/job-beat.ts';
import { LEASE_BEAT_MS, REF_CHECK_MS, jobRef, slotMemory, setRun } from '../src/job-lease.ts';
import { takeLease } from '../src/job-take.ts';
import {
  LEASE_READ_TTL_MS,
  LEASE_READ_WINDOW_MS,
  forget,
  openLog,
  readLeases,
} from '../src/lease-read.ts';
import { inMinutes, jobNode, jobSlot, jobWorld, seedLease, value } from '../src/testkit/job-rig.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';

const MINUTE = 60_000;

function sweepNode(): JobNode {
  return jobNode(jobWorld(), jobSlot('sweep'));
}

function calls(node: JobNode, method: string) {
  return node.world.tracker.calls.filter((call) => call.method === method);
}

function now(node: JobNode): number {
  return node.world.clock.now();
}

async function read(node: JobNode, issues: readonly number[] = [SAMPLE_SWEEP_LOG]) {
  return value(readLeases(node.ports, node.memory, issues, now(node)));
}

async function take(node: JobNode) {
  return value(takeLease(node.ports, { self: node.self, memory: node.memory, now: now(node) }));
}

async function beat(node: JobNode, force = false) {
  return value(
    beatLease(node.ports, { self: node.self, memory: node.memory, now: now(node), force }),
  );
}

describe('lease-read: unit tests generated from this BDD description: Feature: the job leases of one machine are read from the sweep log with a short window and a shared short cache. Given job slots that share one lease memory and one tracker, When a slot takes, beats, confirms or releases a lease, Then the read asks only for comments edited within the lease cap, slots inside the cache time share one read and one open log lookup, an own write or a release clears the cache, a failed read is never cached, the claim ref is checked once per check time, and a lease that nobody edited within the window is not found', () => {
  it('[JLR-01] a lease read asks for the comments of the last 90 minutes, not 7 days (valid)', async () => {
    const node = sweepNode();
    await read(node);
    expect(LEASE_READ_WINDOW_MS).toBe(90 * MINUTE);
    expect(calls(node, 'comments')[0]?.args).toStrictEqual([
      SAMPLE_SWEEP_LOG,
      isoOf(now(node) - LEASE_READ_WINDOW_MS),
    ]);
  });

  it('[JLR-02] two reads inside the cache time call the tracker once and a read after it calls again (valid)', async () => {
    const node = sweepNode();
    await read(node);
    await node.world.clock.advance(LEASE_READ_TTL_MS - 1);
    await read(node);
    expect(calls(node, 'comments')).toHaveLength(1);
    await node.world.clock.advance(1);
    await read(node);
    expect(calls(node, 'comments')).toHaveLength(2);
  });

  it('[JLR-03] two slots that share one lease memory share one read of the same issue (valid)', async () => {
    const world = jobWorld();
    const first = jobNode(world, jobSlot('sweep'));
    const second = jobNode(world, jobSlot('watch'));
    await read(first);
    await value(readLeases(second.ports, first.memory, [SAMPLE_SWEEP_LOG], now(second)));
    expect(calls(first, 'comments')).toHaveLength(1);
  });

  it('[JLR-04] a read of two issues reads each issue once and caches each by itself (valid)', async () => {
    const node = sweepNode();
    await read(node, [SAMPLE_SWEEP_LOG, 77, SAMPLE_SWEEP_LOG]);
    expect(calls(node, 'comments')).toHaveLength(2);
    await read(node, [77]);
    await read(node, [SAMPLE_SWEEP_LOG]);
    expect(calls(node, 'comments')).toHaveLength(2);
  });

  it('[JLR-05] forget clears the cache so the next read calls the tracker (valid)', async () => {
    const node = sweepNode();
    await read(node);
    forget(node.memory);
    await read(node);
    expect(calls(node, 'comments')).toHaveLength(2);
  });

  it('[JLR-06] a failed read is not cached and the next read asks again (invalid)', async () => {
    const node = sweepNode();
    node.world.tracker.failNext('comments', 'outage');
    const failed = await readLeases(node.ports, node.memory, [SAMPLE_SWEEP_LOG], now(node))({});
    expect(failed.kind).toBe('failure');
    expect(node.memory.reads.size).toBe(0);
    await read(node);
    expect(calls(node, 'comments')).toHaveLength(2);
  });

  it('[JLR-07] a clock that went back is not a cache hit (exceptional)', async () => {
    const node = sweepNode();
    const at = now(node);
    await value(readLeases(node.ports, node.memory, [SAMPLE_SWEEP_LOG], at + MINUTE));
    await value(readLeases(node.ports, node.memory, [SAMPLE_SWEEP_LOG], at));
    expect(calls(node, 'comments')).toHaveLength(2);
  });

  it('[JLR-08] the open log is looked up once inside the cache time and again after it (valid)', async () => {
    const node = sweepNode();
    let lookups = 0;
    const ports = {
      ...node.ports,
      tracker: {
        ...node.tracker,
        claimRefs: node.world.tracker.claimRefs,
        createRef: node.world.tracker.createRef,
        deleteRef: node.world.tracker.deleteRef,
        sweepLog: () => async () => {
          lookups += 1;
          return Promise.resolve(ok({ number: 901 }));
        },
      },
    };
    const first = await value(openLog(ports, node.memory, now(node)));
    const second = await value(openLog(ports, node.memory, now(node) + LEASE_READ_TTL_MS - 1));
    expect([first, second, lookups]).toStrictEqual([901, 901, 1]);
    await value(openLog(ports, node.memory, now(node) + LEASE_READ_TTL_MS));
    expect(lookups).toBe(2);
  });

  it('[JLR-09] no open log and a failed lookup give undefined and are not cached (invalid, exceptional)', async () => {
    const node = sweepNode();
    node.world.openLog = undefined;
    expect(await value(openLog(node.ports, node.memory, now(node)))).toBeUndefined();
    node.world.openLog = { number: 901 };
    expect(await value(openLog(node.ports, node.memory, now(node)))).toBe(901);
  });

  it('[JLR-10] a beat after the cache time reads the sweep log once and a forced beat 10 s later reads nothing (valid)', async () => {
    const node = sweepNode();
    await take(node);
    const before = calls(node, 'comments').length;
    await node.world.clock.advance(LEASE_BEAT_MS);
    await beat(node);
    await node.world.clock.advance(10_000);
    await beat(node, true);
    expect(calls(node, 'comments').length - before).toBe(1);
    expect(calls(node, 'comments').every((call) => call.args.length === 2)).toBe(true);
  });

  it('[JLR-11] a lease that nobody edited for the whole window is not found and the beat is lost (exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    expect(node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(1);
    await node.world.clock.advance(LEASE_READ_WINDOW_MS + MINUTE);
    const state = await beat(node, true);
    expect(state.kind).toBe('lost');
  });

  it('[JLR-12] a release reads fresh and leaves no cached live lease for the next reader (valid)', async () => {
    const node = sweepNode();
    await take(node);
    expect(
      await value(
        releaseLease(node.ports, { self: node.self, memory: node.memory, now: now(node) }),
      ),
    ).toBe('released');
    expect(node.memory.reads.size).toBe(0);
    seedLease(node.world, {
      id: 5,
      job: 'watch',
      holder: 'octo/lap/lap-watch',
      leaseUntil: inMinutes(5),
    });
    const leases = await read(node);
    expect(leases.some((lease) => lease.id === 5)).toBe(true);
  });

  it('[JLR-13] the claim ref is checked at the first beat and then once per check time (valid)', async () => {
    const node = sweepNode();
    await take(node);
    const taken = calls(node, 'claimRefs').length;
    await node.world.clock.advance(LEASE_BEAT_MS);
    await beat(node, true);
    const first = calls(node, 'claimRefs').length - taken;
    await node.world.clock.advance(LEASE_BEAT_MS);
    await beat(node, true);
    expect(calls(node, 'claimRefs').length - taken).toBe(first);
    await node.world.clock.advance(REF_CHECK_MS);
    await beat(node, true);
    expect(calls(node, 'claimRefs').length - taken).toBe(first + 1);
  });

  it('[JLR-14L] the first create of a job ref names the lease comment that follows, and a refused create posts and deletes nothing (valid, exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    expect(calls(node, 'createRef').map((call) => call.args[2])).toStrictEqual([1]);
    const full = sweepNode();
    full.world.tracker.failNext('createRef', 'rate-limited');
    await take(full);
    expect(calls(full, 'postComment')).toHaveLength(0);
    expect(calls(full, 'deleteRef')).toHaveLength(0);
  });

  it('[JLR-14] a deleted claim ref is made again at the next ref check (exceptional)', async () => {
    const node = sweepNode();
    await take(node);
    await value(node.tracker.deleteRef(jobRef('sweep')));
    slotMemory(node.memory, node.self.slot).refCheckedAt = undefined;
    await node.world.clock.advance(LEASE_BEAT_MS);
    await beat(node, true);
    expect(node.world.tracker.refs()).toContain(jobRef('sweep'));
  });
});

it('checks the actual lease and active run again before publishing a delayed result', async () => {
  const node = sweepNode();
  const { ports, self, memory } = node;
  const run = `${self.agentId}@20260101T000000Z`;
  expect(await value(stillHeld(ports, self, run))).toBe(false);
  await take(node);
  await value(beatLease(ports, { self, memory, now: now(node), force: true, run }));
  await value(setRun(ports, self.slot, (held) => (held === null ? null : { ...held, runId: run })));
  expect(await value(stillHeld(ports, self, run))).toBe(true);
  expect(await value(stillHeld(ports, self, `${run}-old`))).toBe(false);
  await node.world.clock.advance(31 * MINUTE);
  expect(await value(stillHeld(ports, self, run))).toBe(false);
});
