import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { RunRecord, SlotRole } from '@better-effect/zf-model';
import { slotRoomPathOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { placeFor } from '../src/wiring-place.ts';
import { plannedPlaceFor } from '../src/wiring-planned.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const ROOM = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
const MERGE = sampleRun({ state: 'merge', worktree: null, orderDigest: 'digest' });
const SPEED = { nextQuestionCacheMs: 0, upfrontScratch: true };

interface Seed {
  readonly record?: RunRecord;
  readonly role?: SlotRole;
  readonly lazy?: readonly ('claude' | 'codex' | 'grok')[] | undefined;
  readonly sandbox?: boolean;
}

function bed(seed: Seed) {
  const { record = MERGE, role = 'worker', lazy, sandbox = false } = seed;
  const base = testDeps({
    git: { commonDir: COMMON_DIR, remote: { 'origin/main': 'a'.repeat(40) } },
    state: sampleState({
      slots: [sampleSlot({ phase: 'ordered', run: record, role, harness: 'claude' })],
    }),
    plan: {
      config: sampleConfig({
        sandboxWorkOrders: sandbox,
        ...(lazy === undefined ? {} : { orderSpeed: { ...SPEED, lazyRoomHarnesses: lazy } }),
      }),
    },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  const rooms = (): number => base.git.calls.filter((call) => call.method === 'addWorktree').length;
  return { c, base, rooms };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

describe('place of a text reply order with no room: unit tests generated from this BDD description: Given a merge order with a digest and a harness in orderSpeed.lazyRoomHarnesses, When the director builds the place for the send, Then it makes no room, calls git for no worktree and gives the same place as with a room and as the warm start planned (ADPZ-01, ADPZ-02); When the list is absent, empty or names another harness, Then the room is made first as before (ADPZ-03); and When the order has no digest, is a job or the sandbox of the work orders is on, Then the room is made too (ADPZ-04)', () => {
  it('[ADPZ-01] a merge order is placed in its run folder with no room and no git call (valid)', async () => {
    const b = bed({ lazy: ['claude'] });
    const place = await valueOf(placeFor(b.c)(SAMPLE_SLOT));
    expect(place).toStrictEqual({
      root: MERGE.runDir,
      writable: [MERGE.runDir],
      readOnly: [SAMPLE_MAIN_CLONE, COMMON_DIR, ROOM],
      confine: true,
      textReply: true,
    });
    expect(b.base.git.calls).toStrictEqual([]);
    expect(b.base.log.events.map((event) => event.event)).not.toContain('room-ready');
  });

  it('[ADPZ-02] the place equals the place with a room and the planned place, so the warm harness keeps its launch key (valid)', async () => {
    const lazy = bed({ lazy: ['claude'] });
    const before = bed({ lazy: undefined });
    const place = await valueOf(placeFor(lazy.c)(SAMPLE_SLOT));
    expect(place).toStrictEqual(await valueOf(placeFor(before.c)(SAMPLE_SLOT)));
    expect(place).toStrictEqual(await valueOf(plannedPlaceFor(lazy.c)(SAMPLE_SLOT)));
    expect(lazy.rooms()).toBe(0);
    expect(before.rooms()).toBe(1);
  });

  it('[ADPZ-03] with no list, an empty list or another harness in the list the room is made first (invalid)', async () => {
    for (const lazy of [undefined, [], ['codex']] as const) {
      const b = bed({ lazy });
      expect((await valueOf(placeFor(b.c)(SAMPLE_SLOT)))?.textReply).toBe(true);
      expect(b.rooms()).toBe(1);
    }
  });

  it('[ADPZ-04] an order with no digest, a job order and an order in the sandbox still get their room (exceptional)', async () => {
    const plain = sampleRun({ state: 'merge', worktree: null });
    for (const seed of [{ record: plain }, { role: 'sweep' }, { sandbox: true }] as const) {
      const b = bed({ lazy: ['claude'], ...seed });
      expect(await valueOf(placeFor(b.c)(SAMPLE_SLOT))).toBeDefined();
      expect(b.rooms()).toBe(1);
    }
  });
});
