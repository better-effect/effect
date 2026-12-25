import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { launchKeyOf } from '@better-effect/zf-sessions';
import type { LaunchKeyInput } from '@better-effect/zf-sessions';
import { sessionRig } from '@better-effect/zf-sessions/testkit';
import { slotRoomPathOf } from '@better-effect/zf-worktrees';
import type { FakeGit, FakeLog, GitSeed } from '@better-effect/zf-testkit';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../../src/loop-context.ts';
import type { WiringContext } from '../../src/loop-context.ts';
import { testDeps, testHeavy } from './context.ts';

export const ROOM_MAIN = 'a'.repeat(40);
export const ROOM_COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
export const SLOT_ROOM = slotRoomPathOf(SAMPLE_MAIN_CLONE, '.worktrees', SAMPLE_SLOT);
export const LEFT_RUN = sampleRun({
  runId: 'octo/mbp/mbp-worker-1@20261224T050000Z',
  state: 'plan',
  worktree: null,
});
export const NEXT_RUN = sampleRun({ state: 'plan-review', worktree: null, orderDigest: 'digest' });

export interface RoomWorld {
  readonly c: WiringContext;
  readonly log: FakeLog;
  readonly git: FakeGit;
}

export function roomWorldOf(seed: GitSeed, state?: DirectorState): RoomWorld {
  const base = testDeps({
    git: {
      commonDir: ROOM_COMMON_DIR,
      remote: { 'origin/main': ROOM_MAIN },
      worktrees: [{ path: SLOT_ROOM, head: ROOM_MAIN, branch: undefined }],
      marks: { [SLOT_ROOM]: LEFT_RUN.runId },
      statuses: { [SLOT_ROOM]: ['A  packages/lint/test/zz-probe-mapping.spec.ts'] },
      ...seed,
    },
    state: state ?? sampleState({ slots: [sampleSlot({ phase: 'claimed', run: NEXT_RUN })] }),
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
    commonDir: ROOM_COMMON_DIR,
  };
  return { c, log: base.log, git: base.git };
}

export async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

export function keyOf(place: HarnessPlace | undefined): string | undefined {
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

export function eventsOf(log: FakeLog, name: string): readonly unknown[] {
  return log.events.filter((event) => event.event === name).map((event) => event.detail);
}
