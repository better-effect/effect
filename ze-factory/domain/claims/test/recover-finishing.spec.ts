import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_RUN, SAMPLE_TIME, sampleRun } from '@better-effect/zf-testkit';
import { finishBeats, recoverAll } from '../src/recover.ts';
import type { RecoverAction } from '../src/recover.ts';
import { OTHER_AGENT, claimBody, comment } from '../src/testkit/claim-rig.ts';
import {
  MIN,
  NEW_LEASE,
  claimIDOf,
  countOf,
  issueOf,
  ownClaimBody,
  recoverWorld,
  slotName,
  slotWith,
} from './support/recover-world.ts';
import type { RecoverWorld } from './support/recover-world.ts';

const SLOT = slotName(1);
const RESUME = Object.freeze({
  kind: 'finish',
  slot: SLOT,
  outcome: undefined,
  cause: 'resume',
});

async function actionsOf(world: RecoverWorld): Promise<readonly RecoverAction[]> {
  const done = await recoverAll(world.ports, { now: world.r.clock.now() })({});
  return done.kind === 'ok' ? done.value : [];
}

describe('recovery of a finishing run: unit tests generated from this BDD description: Given a run in the phase finishing in the state file of an earlier runner, When the start recovers it, Then the run gets one late beat and a beat loop, so its claim lives while its gates run again (RSM-01); When its ending is stored or its claim is released, Then it gets no beat (RSM-02, RSM-03); When the claim of another run is newest, Then the run ends as ownership-lost with no write (RSM-04); When the comments or the beat fail, Then the finish goes on and the slot task beats (RSM-05, RSM-06)', () => {
  it('[RSM-01] a finishing run with its own newest claim gets a new lease and a beat loop (valid)', async () => {
    const world = recoverWorld({ slots: [slotWith(1, 'finishing')] });
    expect(await actionsOf(world)).toStrictEqual([RESUME]);
    expect(countOf(world, 'editComment')).toBe(1);
    expect(world.r.cell.get().slots[0]?.run?.leaseUntil).toBe(NEW_LEASE);
    expect(world.r.cell.get().slots[0]?.run?.outcome).toBeNull();
    expect(world.continued.map((each) => each.runId)).toStrictEqual([SAMPLE_RUN]);
  });

  it('[RSM-02] a stored ending or a done release gets no beat (valid)', async () => {
    const run = sampleRun();
    expect(finishBeats(run)).toBe(true);
    const stored = recoverWorld({ slots: [slotWith(1, 'finishing', { outcome: 'failed' })] });
    const released = recoverWorld({
      slots: [slotWith(1, 'finishing', { finish: { ...run.finish, released: true } })],
    });
    expect(await actionsOf(stored)).toStrictEqual([RESUME]);
    expect(await actionsOf(released)).toStrictEqual([RESUME]);
    expect(countOf(stored, 'editComment') + countOf(released, 'editComment')).toBe(0);
    expect([...stored.continued, ...released.continued]).toStrictEqual([]);
  });

  it('[RSM-03] a released marker of this run gets no beat, and the finish reads the end itself (invalid)', async () => {
    const line = `RELEASED stage=red worker=${SAMPLE_AGENT} lease-until=none reason=done run=${SAMPLE_RUN}`;
    const world = recoverWorld({
      slots: [slotWith(1, 'finishing')],
      comments: {
        [issueOf(1)]: [
          comment(claimIDOf(1), isoOf(SAMPLE_TIME), ownClaimBody(1)),
          comment(300, isoOf(SAMPLE_TIME + MIN), line),
        ],
      },
    });
    expect(await actionsOf(world)).toStrictEqual([RESUME]);
    expect(countOf(world, 'editComment')).toBe(0);
    expect(world.continued).toStrictEqual([]);
  });

  it('[RSM-04] a newer claim of another run ends the run as ownership-lost and writes nothing on the item (invalid)', async () => {
    const other = claimBody({
      stage: 'red',
      run: `${OTHER_AGENT}@20261218T095900Z`,
      leaseUntil: NEW_LEASE,
    });
    const world = recoverWorld({
      slots: [slotWith(1, 'finishing')],
      comments: {
        [issueOf(1)]: [
          comment(claimIDOf(1), isoOf(SAMPLE_TIME), ownClaimBody(1)),
          comment(300, isoOf(SAMPLE_TIME + MIN), other),
        ],
      },
    });
    expect((await actionsOf(world))[0]).toMatchObject({ outcome: 'ownership-lost' });
    expect(world.r.cell.get().slots[0]?.run?.outcome).toBe('ownership-lost');
    expect(countOf(world, 'editComment') + countOf(world, 'postComment')).toBe(0);
    expect(world.continued).toStrictEqual([]);
  });

  it('[RSM-05] unread comments keep the finish and leave the beat to the slot task (exceptional)', async () => {
    const world = recoverWorld({ slots: [slotWith(1, 'finishing')] });
    world.r.tracker.failNext('comments', 'permission-denied');
    world.r.tracker.failNext('comments', 'permission-denied');
    expect(await actionsOf(world)).toStrictEqual([RESUME]);
    expect(world.r.cell.get().slots[0]?.phase).toBe('finishing');
    expect(world.r.cell.get().slots[0]?.run?.outcome).toBeNull();
    expect(world.continued).toStrictEqual([]);
  });

  it('[RSM-06] a beat edit that the tracker refuses keeps the finish and the old lease (exceptional)', async () => {
    const world = recoverWorld({ slots: [slotWith(1, 'finishing')] });
    world.r.tracker.failNext('editComment', 'rate-limited');
    expect(await actionsOf(world)).toStrictEqual([RESUME]);
    expect(world.r.cell.get().slots[0]?.run?.leaseUntil).not.toBe(NEW_LEASE);
    expect(world.continued).toStrictEqual([]);
  });
});
