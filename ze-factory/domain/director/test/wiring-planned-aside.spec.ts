import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { launchKeyOf } from '@better-effect/zf-sessions';
import type { LaunchKeyInput } from '@better-effect/zf-sessions';
import { sessionRig } from '@better-effect/zf-sessions/testkit';
import { slotRoomPathOf } from '@better-effect/zf-worktrees';
import type { FakeLog, GitSeed } from '@better-effect/zf-testkit';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { setRoomsAside } from '../src/finish-room-aside.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { plannedPlaceFor } from '../src/wiring-planned.ts';
import { placeFor } from '../src/wiring-place.ts';
import { testDeps, testHeavy } from './support/context.ts';

const MAIN = 'a'.repeat(40);
const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const ROOM = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
const LEFT = sampleRun({
  runId: 'octo/mbp/mbp-worker-1@20261224T050000Z',
  state: 'plan',
  worktree: null,
});
const NEXT = sampleRun({ state: 'plan-review', worktree: null, orderDigest: 'digest' });

function contextOf(seed: GitSeed): { readonly c: WiringContext; readonly log: FakeLog } {
  const base = testDeps({
    git: {
      commonDir: COMMON_DIR,
      remote: { 'origin/main': MAIN },
      worktrees: [{ path: ROOM, head: MAIN, branch: undefined }],
      marks: { [ROOM]: LEFT.runId },
      statuses: { [ROOM]: ['A  packages/lint/test/zz-probe-mapping.spec.ts'] },
      ...seed,
    },
    state: sampleState({ slots: [sampleSlot({ phase: 'claimed', run: NEXT })] }),
    plan: { config: sampleConfig({ sandboxWorkOrders: true }) },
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
  return { c, log: base.log };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

function keyOf(place: HarnessPlace | undefined): string | undefined {
  if (place === undefined) return undefined;
  const base = fakeHarness('claude', {});
  const naming = {
    ...base,
    session: {
      ...base.session,
      startCommand: (input: Parameters<typeof base.session.startCommand>[0]): readonly string[] => [
        'claude',
        input.place.root,
        ...(input.place.readOnly ?? []).flatMap((folder) => ['--read-only', folder]),
      ],
    },
  };
  const deps = { ...sessionRig().deps, harnessOf: () => naming, harnesses: [naming] };
  const input: LaunchKeyInput = {
    slot: SAMPLE_SLOT,
    harness: 'claude',
    model: 'claude-sonnet-5-5',
    role: 'worker',
    place,
  };
  return launchKeyOf(deps, input);
}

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

describe('planned and real place after a run that left changes: unit tests generated from this BDD description: Given a slot room that an earlier plan run left with a staged probe spec, When that run ends and the next read only order of the slot plans its place and then gets its real place, Then the room is set aside at the end of the earlier run, the real place uses a clean room at the slot path, and the planned place and the real place give the same launch key, while with no set aside the real place falls back to a room of the run and the launch keys differ, which ended the warm harness of each order (ADLR-06 to ADLR-08)', () => {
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

  it('[ADLR-07] with no set aside the real place falls back to a room of the run and the launch key differs (invalid)', async () => {
    const { c, log } = contextOf({});
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const real = await valueOf(placeFor(c)(SAMPLE_SLOT));
    expect(real?.readOnly).not.toContain(ROOM);
    expect(keyOf(real)).not.toBe(keyOf(planned));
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
