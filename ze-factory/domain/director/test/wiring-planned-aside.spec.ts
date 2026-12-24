import { describe, expect, it } from '@rstest/core';
import { SAMPLE_SLOT } from '@better-effect/zf-testkit';
import { setRoomsAside } from '../src/finish-room-aside.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { plannedPlaceFor } from '../src/wiring-planned.ts';
import { placeFor } from '../src/wiring-place.ts';
import { LEFT_RUN, SLOT_ROOM, keyOf, roomWorldOf, valueOf } from './support/room-place.ts';

const ROOM = SLOT_ROOM;
const LEFT = LEFT_RUN;
const contextOf = roomWorldOf;

async function asideAfter(c: WiringContext): Promise<void> {
  const deps = {
    git: c.git,
    gitLock: c.lock,
    mainClone: c.plan.mainClone,
    worktreesFolder: c.plan.config.worktreesFolder,
    log: c.deps.log,
  };
  await valueOf(setRoomsAside(deps, { slot: SAMPLE_SLOT, role: 'worker', run: LEFT }));
}

describe('planned and real place after a run that left changes: unit tests generated from this BDD description: Given a slot room that an earlier plan run left with a staged probe spec, When that run ends and the next read only order of the slot plans its place and then gets its real place, Then the room is set aside at the end of the earlier run, the real place uses a clean room at the slot path, and the planned place and the real place give the same launch key, while with no set aside the real place falls back to a room of the run and the launch keys are still the same, because the main clone holds both rooms (ADLR-06 to ADLR-08)', () => {
  it('[ADLR-06] after the room is set aside the real place equals the planned place and the launch keys are the same (valid)', async () => {
    const { c, log } = contextOf({});
    await asideAfter(c);
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real).toStrictEqual(planned);
    expect(keyOf(real)).toBe(keyOf(planned));
    expect(keyOf(real)).toBeDefined();
    expect(log.events.some((event) => event.event === 'room-kept')).toBe(false);
  });

  it('[ADLR-07] with no set aside the real place falls back to a room of the run and the launch key is still the same (invalid)', async () => {
    const { c, log } = contextOf({});
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(ROOM);
    expect(keyOf(real)).toBe(keyOf(planned));
    expect(log.events.some((event) => event.event === 'room-kept')).toBe(true);
  });

  it('[ADLR-08] a room where a process still works is not set aside, and the acquire still falls back to a room of the run (exceptional)', async () => {
    const { c, log } = contextOf({ processes: { [ROOM]: [{ pid: 4, command: 'node probe.ts' }] } });
    await asideAfter(c);
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(ROOM);
    expect(log.events.some((event) => event.event === 'room-set-aside')).toBe(false);
  });
});
