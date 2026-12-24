import { describe, expect, it } from '@rstest/core';
import { RUN_FILES, runFolderOf } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { SAMPLE_MAIN_CLONE, SAMPLE_SLOT, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { asideStampNameOf, asideStampOf, scratchRootOf } from '@better-effect/zf-worktrees';
import type { WiringContext } from '../src/loop-context.ts';
import { instanceOf } from '../src/wiring-leftovers.ts';
import { plannedPlaceFor } from '../src/wiring-planned.ts';
import { placeFor } from '../src/wiring-place.ts';
import {
  LEFT_RUN,
  NEXT_RUN,
  ROOM_COMMON_DIR,
  SLOT_ROOM,
  eventsOf,
  keyOf,
  roomWorldOf,
  valueOf,
} from './support/room-place.ts';
import type { RoomWorld } from './support/room-place.ts';

async function endedLeft(c: WiringContext): Promise<void> {
  const folder = runFolderOf(ROOM_COMMON_DIR, c.plan.config.scratchFolder, LEFT_RUN.runId);
  const files = runFilesOf(c.deps.files.runs);
  await valueOf(files.writeText(`${folder}/${RUN_FILES.ended}`, `${LEFT_RUN.runId}\n`));
}

async function worldOf(seed: GitSeed = {}, live = false): Promise<RoomWorld> {
  const slots = [sampleSlot({ phase: 'claimed', run: NEXT_RUN })];
  const state = sampleState({
    slots: live ? [...slots, sampleSlot({ slot: 'mbp-worker-2', run: LEFT_RUN })] : slots,
  });
  const world = roomWorldOf(seed, state);
  await valueOf(world.c.git.markWorktree(SLOT_ROOM, LEFT_RUN.runId, instanceOf(world.c)));
  await endedLeft(world.c);
  return world;
}

function asideTo(c: WiringContext): string {
  const name = asideStampNameOf(asideStampOf(c.deps.clock.now()));
  return `${scratchRootOf(SAMPLE_MAIN_CLONE, c.plan.config.worktreesFolder, LEFT_RUN.runId)}/${name}`;
}

async function listed(c: WiringContext): Promise<readonly string[]> {
  return (await valueOf(c.git.worktrees())).map((tree) => tree.path);
}

describe('slot room set aside when the next order acquires it: unit tests generated from this BDD description: Given a slot room that an ended run of this runner left with changes before the run end set aside existed, When the next read only order of the slot gets its real place, Then the old room is moved under the run folder of the run that left it with the event room-set-aside at acquire, a clean room is made at the slot path, and the real place and the launch key equal the planned ones, while a room of a live run or a room where a process works is kept and the order falls back to a room of its run, and a move that fails keeps the old room with its changes and falls back (ADLA-01 to ADLA-04)', () => {
  it('[ADLA-01] a dirty slot room of an ended run is moved aside and the real place and launch key equal the planned ones (valid)', async () => {
    const { c, log } = await worldOf();
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real).toStrictEqual(planned);
    expect(keyOf(real)).toBe(keyOf(planned));
    expect(keyOf(real)).toBeDefined();
    const to = asideTo(c);
    expect(eventsOf(log, 'room-set-aside')).toStrictEqual([{ path: SLOT_ROOM, to, at: 'acquire' }]);
    expect(eventsOf(log, 'room-kept')).toStrictEqual([]);
    expect(await listed(c)).toContain(to);
    expect(await valueOf(c.git.readWorktreeMark(to))).toBe(LEFT_RUN.runId);
    expect(await valueOf(c.git.readWorktreeMark(SLOT_ROOM))).toBe(NEXT_RUN.runId);
  });

  it('[ADLA-02] a slot room whose run is live in another slot is kept and the order falls back to a room of its run with the same launch key (invalid)', async () => {
    const { c, log } = await worldOf({}, true);
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(SLOT_ROOM);
    expect(keyOf(real)).toBe(keyOf(planned));
    expect(eventsOf(log, 'room-set-aside')).toStrictEqual([]);
    expect(eventsOf(log, 'room-kept')).toHaveLength(1);
  });

  it('[ADLA-03] a slot room where a process works is kept and the order falls back to a room of its run (invalid)', async () => {
    const { c, log } = await worldOf({
      processes: { [SLOT_ROOM]: [{ pid: 9, command: 'node probe.ts' }] },
    });
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(SLOT_ROOM);
    expect(eventsOf(log, 'room-set-aside')).toStrictEqual([]);
    expect(JSON.stringify(eventsOf(log, 'room-kept'))).toContain('process 9');
  });

  it('[ADLA-04] a move that git refuses keeps the old room with its mark at the slot path and the order falls back to a room of its run (exceptional)', async () => {
    const { c, log, git } = await worldOf();
    git.failNext('moveWorktree', 'fatal: failed to move');
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(SLOT_ROOM);
    expect(eventsOf(log, 'room-set-aside')).toStrictEqual([]);
    expect(JSON.stringify(eventsOf(log, 'room-kept'))).toContain('failed to move');
    expect(await listed(c)).toContain(SLOT_ROOM);
    expect(await valueOf(c.git.readWorktreeMark(SLOT_ROOM))).toBe(LEFT_RUN.runId);
  });
});
