import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { sampleRun } from '@better-effect/zf-testkit';
import { HOLD_DEADLINE_MS, HOLD_WIDTH, holdAll } from '../src/hold-all.ts';
import { recoverAll } from '../src/recover.ts';
import type { RecoverPorts } from '../src/recover.ts';
import { OTHER_AGENT, claimBody, comment } from '../src/testkit/claim-rig.ts';
import {
  MIN,
  NEW_LEASE,
  OLD_LEASE,
  countOf,
  issueOf,
  recoverWorld,
  slotName,
  slotWith,
} from './support/recover-world.ts';
import type { RecoverWorld } from './support/recover-world.ts';

const COUNT = 9;

function slots(count: number): ReturnType<typeof slotWith>[] {
  return Array.from({ length: count }, (_, at) => slotWith(at + 1, 'claimed'));
}

async function heldOf(world: RecoverWorld, ports = world.ports): Promise<ReadonlySet<string>> {
  const done = await run(holdAll(ports), {}, { clock: world.r.clock });
  return done.kind === 'ok' ? done.value : panic(new Error(`hold did not return: ${done.kind}`));
}

function detailOf(world: RecoverWorld, name: string): unknown {
  return world.r.log.events.find((event) => event.event === name)?.detail;
}

function metered(world: RecoverWorld): {
  readonly ports: RecoverPorts;
  readonly peak: () => number;
} {
  let inflight = 0;
  let peak = 0;
  const { tracker } = world.ports;
  const ports: RecoverPorts = {
    ...world.ports,
    tracker: {
      ...tracker,
      editComment: (id, body) =>
        op<{ errors: TrackerError }>('slow-edit')(async (ctx) => {
          inflight += 1;
          peak = Math.max(peak, inflight);
          await Promise.resolve();
          inflight -= 1;
          await ctx.use(tracker.editComment(id, body));
        }),
    },
  };
  return { ports, peak: () => peak };
}

describe('hold of the claims at start: unit tests generated from this BDD description: Given the claims of the state file of an earlier runner, When the start holds them, Then each own claim gets a new lease and a beat loop at most 6 at a time and the recovery does not beat it again (RSM-27); When a claim is lost, has no comment or belongs to an ended run, Then the hold writes nothing and sends no key (RSM-28); When the tracker hangs, Then the hold ends at its deadline (RSM-29); When the write of one slot fails, Then the recovery of the other slots still happens and the fault comes back (RSM-30); When the start may keep a claim whose lease has enough time left, Then such a claim is held with its beat loop and no write, and a claim with a short lease or a broken time still gets its write (CLF-10, CLF-11)', () => {
  it('[RSM-27] nine own claims are held at the same time up to the width, and the recovery beats none of them again (valid)', async () => {
    const world = recoverWorld({ slots: slots(COUNT) });
    const meter = metered(world);
    const held = await heldOf(world, meter.ports);
    expect(held.size).toBe(COUNT);
    expect(meter.peak()).toBeGreaterThan(1);
    expect(meter.peak()).toBeLessThanOrEqual(HOLD_WIDTH);
    expect(world.r.cell.get().slots.every((slot) => slot.run?.leaseUntil === NEW_LEASE)).toBe(true);
    expect(world.continued).toHaveLength(COUNT);
    expect(world.r.log.events.filter((event) => event.event === 'claim-beaten')).toHaveLength(
      COUNT,
    );
    expect(detailOf(world, 'claims-held')).toMatchObject({
      claims: COUNT,
      held: COUNT,
      cut: false,
    });
    const edits = countOf(world, 'editComment');
    const done = await run(recoverAll(world.ports, { now: world.r.clock.now(), held }));
    expect(done.kind === 'ok' ? done.value.map((action) => action.kind) : []).toStrictEqual(
      slots(COUNT).map(() => 'continue'),
    );
    expect(countOf(world, 'editComment')).toBe(edits);
    expect(world.r.log.events.filter((event) => event.event === 'run-recovered')).toHaveLength(
      COUNT,
    );
  });

  it('[RSM-28] a lost claim, a claim never posted and a run with a stored ending are not held (invalid)', async () => {
    const other = claimBody({
      stage: 'red',
      run: `${OTHER_AGENT}@20261218T095900Z`,
      leaseUntil: NEW_LEASE,
    });
    const world = recoverWorld({
      slots: [
        slotWith(1, 'running'),
        slotWith(2, 'claimed', { claimCommentId: null }),
        slotWith(3, 'finishing', { outcome: 'failed' }),
        slotWith(4, 'finishing', { finish: { ...sampleRun().finish, released: true } }),
      ],
      comments: { [issueOf(1)]: [comment(300, '2026-12-18T09:59:00Z', other)] },
    });
    expect((await heldOf(world)).size).toBe(0);
    expect(countOf(world, 'editComment')).toBe(0);
    expect(countOf(world, 'deleteRef')).toBe(0);
    expect(world.continued).toStrictEqual([]);
    expect(detailOf(world, 'claims-held')).toMatchObject({ claims: 1, held: 0 });
  });

  it('[RSM-29] a tracker that hangs is cut at the deadline, and the claim keeps its old lease (exceptional)', async () => {
    const world = recoverWorld({ slots: slots(1) });
    const ports: RecoverPorts = {
      ...world.ports,
      tracker: {
        ...world.ports.tracker,
        comments: () => op('hang')(async () => Promise.race<never>([])),
      },
    };
    const holding = heldOf(world, ports);
    for (let flush = 0; flush < 6; flush += 1) await world.r.clock.advance(0);
    await world.r.clock.advance(HOLD_DEADLINE_MS);
    expect((await holding).size).toBe(0);
    expect(detailOf(world, 'claims-held')).toMatchObject({ cut: true, held: 0 });
    expect(world.r.cell.get().slots[0]?.run?.leaseUntil).toBe(OLD_LEASE);
  });

  it('[RSM-30] one slot that cannot be cleared does not hold the others back, and its fault is returned (exceptional)', async () => {
    const free = { ...slotWith(1, 'free'), run: null };
    const world = recoverWorld({
      slots: [
        { ...free, session: { ...free.session, state: 'used' } },
        slotWith(2, 'claimed'),
        slotWith(3, 'claimed'),
      ],
    });
    const ports: RecoverPorts = {
      ...world.ports,
      clear: () =>
        op<{ errors: StateError }>('no-clear')(async (ctx) =>
          Promise.resolve(ctx.fail(new StateError({ message: 'full', file: 'x', problems: [] }))),
        ),
    };
    const done = await run(recoverAll(ports, { now: world.r.clock.now() }));
    expect(done.kind).toBe('failure');
    expect(world.continued.map((claimed) => claimed.slot)).toStrictEqual([
      slotName(2),
      slotName(3),
    ]);
  });

  it('[CLF-10] a claim with enough lease left is held with no read and no write, and the recovery takes it as held (valid)', async () => {
    const world = recoverWorld({ slots: slots(COUNT) });
    const done = await run(holdAll(world.ports, { keepMs: 5 * MIN }), {}, { clock: world.r.clock });
    const held = done.kind === 'ok' ? done.value : new Set<string>();
    expect(held.size).toBe(COUNT);
    expect(world.r.tracker.calls).toStrictEqual([]);
    expect(world.continued).toHaveLength(COUNT);
    expect(world.r.cell.get().slots.every((slot) => slot.run?.leaseUntil === OLD_LEASE)).toBe(true);
    expect(detailOf(world, 'claims-held')).toMatchObject({ held: COUNT, kept: COUNT });
  });

  it('[CLF-11] a short lease and a lease time that cannot be read are beaten as before (invalid, exceptional)', async () => {
    const world = recoverWorld({
      slots: [slotWith(1, 'claimed'), slotWith(2, 'claimed', { leaseUntil: 'none' })],
    });
    await run(holdAll(world.ports, { keepMs: 60 * MIN }), {}, { clock: world.r.clock });
    expect(countOf(world, 'editComment')).toBe(2);
    expect(detailOf(world, 'claims-held')).toMatchObject({ claims: 2, kept: 0 });
  });
});
