import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { roomPathOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { instanceOf } from '../src/wiring-leftovers.ts';
import { jobPortsOf } from '../src/wiring-jobs.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const RUN = sampleRun({ worktree: null });
const ROOM = roomPathOf(SAMPLE_MAIN_CLONE, sampleConfig().worktreesFolder, RUN.runId);

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

async function rigOf(git: GitSeed = {}, withRoom = true) {
  const record = sampleSlot({ role: 'sweep', phase: 'running', run: RUN });
  const base = testDeps({ state: sampleState({ slots: [record] }), git });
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
  if (withRoom) {
    await valueOf(base.git.addWorktree({ kind: 'detached', path: ROOM, commitish: 'origin/main' }));
    await valueOf(base.git.markWorktree(ROOM, RUN.runId, instanceOf(c)));
  }
  const steps = stepsOf(c);
  const session = sessionDepsOf(c, new Set<string>());
  const ports = jobPortsOf(c, {
    session,
    launch: launchDepsOf(c, session),
    watch: steps.watchSlot,
    stand: steps.standOnBase,
  });
  return { base, ports };
}

function removals(base: Awaited<ReturnType<typeof rigOf>>['base']): readonly unknown[] {
  return base.git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args);
}

describe('wiring jobs: unit tests generated from this BDD description: Given a job slot with a run and the room of that run, When the clear port of the job runs, Then the harness is ended first and the clean room of the run is removed with a plain remove, a room that holds changes stays and the log names the path and the reason in room-kept, a harness that does not end keeps the room and the log names that reason, and a run that never made a room logs no kept room (ADJE-01 to ADJE-04)', () => {
  it('[ADJE-01] an ended session and a clean room: the room is removed and nothing is logged as kept (valid)', async () => {
    const { base, ports } = await rigOf();
    expect(await valueOf(ports.clear(SAMPLE_SLOT, 'Job order'))).toBe('ended');
    expect(removals(base)).toStrictEqual([[ROOM, false]]);
    expect(base.log.events.some((event) => event.event === 'room-kept')).toBe(false);
  });

  it('[ADJE-02] a room that holds changes stays, and room-kept names the path and the reason (invalid)', async () => {
    const { base, ports } = await rigOf({ statuses: { [ROOM]: ['?? notes.md'] } });
    expect(await valueOf(ports.clear(SAMPLE_SLOT, 'Job order'))).toBe('ended');
    expect(removals(base)).toStrictEqual([]);
    expect(base.log.events.find((event) => event.event === 'room-kept')).toStrictEqual({
      slot: SAMPLE_SLOT,
      event: 'room-kept',
      detail: { path: ROOM, reason: `the room ${ROOM} holds 1 changed paths` },
    });
  });

  it('[ADJE-03] a harness that does not end keeps the room and room-kept names that reason (exceptional)', async () => {
    const { base, ports } = await rigOf();
    await valueOf(
      base.core.open({ name: SAMPLE_SLOT, cwd: SAMPLE_MAIN_CLONE, shell: 'zsh', where: 'w' }),
    );
    await valueOf(base.core.send(SAMPLE_SLOT, "'claude'"));
    base.core.failNext('keys', 'unreachable');
    base.core.failNext('keys', 'unreachable');
    base.core.failNext('keys', 'unreachable');
    const ended = await valueOf(ports.clear(SAMPLE_SLOT, 'Job order'));
    expect(ended).toBe('needs-person');
    expect(removals(base)).toStrictEqual([]);
    expect(base.log.events.find((event) => event.event === 'room-kept')).toStrictEqual({
      slot: SAMPLE_SLOT,
      event: 'room-kept',
      detail: { path: ROOM, reason: 'the harness did not end: needs-person' },
    });
  });

  it('[ADJE-04] a job whose pass ended before its room was made removes nothing and logs no kept room (exceptional)', async () => {
    const { base, ports } = await rigOf({}, false);
    expect(await valueOf(ports.clear(SAMPLE_SLOT, 'Job order'))).toBe('ended');
    expect(removals(base)).toStrictEqual([]);
    expect(base.log.events.some((event) => event.event === 'room-kept')).toBe(false);
  });
});
