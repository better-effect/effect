import { describe, expect, it } from '@rstest/core';
import { sampleIssue } from '@better-effect/zf-testkit';
import type { JobName } from '@better-effect/zf-model';
import { tickJobs } from '../src/jobs.ts';
import { UNBLOCK_RETRY_MS } from '../src/unblock-tick.ts';
import {
  boardIssue,
  boardPull,
  inMinutes,
  jobNode,
  jobSlot,
  jobWorld,
  seedLease,
  simRig,
  value,
} from '../src/testkit/index.ts';

const MINUTE = 60_000;
const P1 = ['priority:P1'];

function rigOf(job: JobName = 'triage', enabled = true) {
  const world = jobWorld({
    issues: [2, 4].map((number) => sampleIssue({ number, labels: P1, body: '' })),
  });
  const node = jobNode(world, jobSlot(job));
  const rig = simRig(node);
  const { board } = rig.sim;
  const green = ['stage:green', 'priority:P1'];
  board.issues = [
    boardIssue(1, green, { blockedBy: 1 }),
    boardIssue(2, P1),
    boardIssue(3, green, { blockedBy: 1 }),
    boardIssue(4, P1),
  ];
  board.pulls = [boardPull(101, 1), boardPull(103, 3)];
  board.blockers.set(1, [{ number: 2, open: true, labels: P1 }]);
  board.blockers.set(3, [{ number: 4, open: true, labels: P1 }]);
  const stall: { at: number | undefined } = { at: undefined };
  const unblock = { perPass: 1, stalledAt: () => stall.at };
  const ports = enabled ? { ...rig.ports, unblock } : rig.ports;
  return {
    world,
    board,
    stall,
    tick: async () => value(tickJobs(ports, { memory: rig.memory, retiring: new Set() })),
    told: (name: string) =>
      node.log.events.filter(({ event }) => event === name).map(({ detail }) => detail),
    taken: () =>
      world.tracker.calls.filter(({ method }) => method === 'addLabel').map(({ args }) => args[0]),
  };
}

describe('unblock tick: unit tests generated from this BDD description: Given a triage slot and the time of the last told stall, When the jobs tick, Then the slot that holds the triage lease runs one unblock pass for each told stall, no stall or a key that is off runs none, a runner with no triage lease says so once, a pass of the model is not disturbed, and a failed board read is tried again after 5 minutes', () => {
  it('[UBT-01] one told stall gives one pass, and the next told stall gives the next one (valid)', async () => {
    const r = rigOf();
    await r.tick();
    expect(r.told('unblock-pass')).toStrictEqual([]);
    await r.world.clock.advance(4 * MINUTE);
    await r.tick();
    r.stall.at = 1;
    await r.tick();
    await r.tick();
    expect(r.taken()).toStrictEqual([2]);
    expect(r.told('unblock-pass')).toHaveLength(1);
    r.board.issues = r.board.issues.filter(({ number }) => number !== 2);
    r.board.blockers.set(1, []);
    r.stall.at = 2;
    await r.tick();
    expect(r.taken()).toStrictEqual([2, 4]);
  });

  it('[UBT-02] the key off or a slot of another job takes nothing (invalid)', async () => {
    const off = rigOf('triage', false);
    off.stall.at = 1;
    await off.tick();
    expect(off.told('unblock-pass')).toStrictEqual([]);
    expect(off.taken()).toStrictEqual([]);
    const sweep = rigOf('sweep');
    sweep.stall.at = 1;
    await sweep.tick();
    await sweep.tick();
    expect(sweep.told('unblock-pass')).toMatchObject([{ why: 'no-lease' }]);
    expect(sweep.taken()).toStrictEqual([]);
  });

  it('[UBT-03] while another machine holds the triage lease this runner takes nothing and says so once (invalid)', async () => {
    const r = rigOf();
    seedLease(r.world, {
      id: 700,
      job: 'triage',
      holder: 'octo/other/other-triage',
      leaseUntil: inMinutes(30),
    });
    r.stall.at = 1;
    await r.tick();
    await r.world.clock.advance(MINUTE);
    await r.tick();
    expect(r.told('unblock-pass')).toMatchObject([{ taken: 0, why: 'no-lease' }]);
    expect(r.taken()).toStrictEqual([]);
  });

  it('[UBT-04] a failed board read is tried again after 5 minutes and not before (exceptional)', async () => {
    const r = rigOf();
    await r.tick();
    await r.world.clock.advance(4 * MINUTE);
    await r.tick();
    r.stall.at = 1;
    r.board.failure = 'HTTP 502';
    await r.tick();
    r.board.failure = undefined;
    await r.tick();
    expect(r.told('unblock-pass')).toMatchObject([{ why: 'board-unread' }]);
    expect(r.taken()).toStrictEqual([]);
    await r.world.clock.advance(UNBLOCK_RETRY_MS);
    await r.tick();
    await r.tick();
    expect(r.taken()).toStrictEqual([2]);
  });

  it('[UBT-05] a pass waits while the model works on a triage pass (exceptional)', async () => {
    const r = rigOf();
    await r.tick();
    r.stall.at = 1;
    await r.tick();
    expect(r.told('unblock-pass')).toStrictEqual([]);
    await r.world.clock.advance(4 * MINUTE);
    await r.tick();
    await r.tick();
    expect(r.told('unblock-pass')).toHaveLength(1);
  });
});
