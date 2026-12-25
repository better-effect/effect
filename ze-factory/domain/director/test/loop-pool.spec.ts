import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { RUN_FILES, StateError, runFolderOf, serialLock } from '@better-effect/zf-model';
import type { RoomPoolConfig } from '@better-effect/zf-model';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { sampleConfig, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import type { HeavyRequest } from '@better-effect/zf-heavy-queue';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory, WiringContext } from '../src/loop-context.ts';
import { launchPool } from '../src/loop-pool.ts';
import type { PoolEntry, PoolReport } from '../src/pool-state.ts';
import type { Steps } from '../src/steps.ts';
import { roomPoolOf } from '../src/pool-plan.ts';
import { tailKey } from '../src/finish-tail.ts';
import { cleanupPortsOf, housekeepingPortsOf } from '../src/wiring-housekeeping.ts';
import { startPruneOf } from '../src/wiring-leftovers.ts';
import { poolPortsOf, roomPoolStepOf, takeRoomOf } from '../src/wiring-pool.ts';
import { recordingQueue } from '../src/testkit/finish-bench.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const REPORT: PoolReport = { action: 'none', dropped: 0 };
const ON: RoomPoolConfig = { size: 2, everySeconds: 20, maxAgeMinutes: 60, minFreeGb: 1 };
const PATH = '/clone/.worktrees/scratch/pool/room-1';

interface Patch {
  readonly size?: number | undefined;
  readonly dryRun?: boolean;
  readonly state?: ReturnType<typeof sampleState>;
  readonly step?: Steps['roomPool'];
}

function contextOf(patch: Patch): LoopContext & Pick<ReturnType<typeof testDeps>, 'log'> {
  const base = testDeps(patch.state === undefined ? {} : { state: patch.state });
  const size = 'size' in patch ? patch.size : 2;
  const steps: Steps = {
    ...quietSteps(),
    ...(patch.step === undefined ? {} : { roomPool: patch.step }),
  };
  return {
    deps: { ...base.deps, steps: () => steps },
    plan: {
      ...base.plan,
      config: sampleConfig(size === undefined ? {} : { roomPool: { ...ON, size } }),
      flags: { ...base.plan.flags, dryRun: patch.dryRun ?? false },
    },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps,
    log: base.log,
  };
}

function wiringOf(base: ReturnType<typeof testDeps>, size: number | undefined): WiringContext {
  return {
    plan: {
      ...base.plan,
      config: sampleConfig(size === undefined ? {} : { roomPool: { ...ON, size } }),
    },
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function spawning(memory: LoopMemory): { readonly count: () => number } {
  let count = 0;
  memory.spawn = (work) => {
    count += 1;
    return { done: run(work), abort: () => undefined };
  };
  return { count: () => count };
}

function entryOf(): PoolEntry {
  return {
    mark: 'octo/mbp/pool@20261224T100000Z',
    since: 0,
    flag: { aborted: false },
    path: PATH,
    status: 'ready',
    note: undefined,
  };
}

const quietStep: Steps['roomPool'] = () =>
  op('fake-pool-pass')(async () => Promise.resolve(REPORT));

describe('loop pool: unit tests generated from this BDD description: Given a loop context with a room pool config and a step that makes the rooms, When the loop launches the pool at a tick, Then the pass starts as a task beside the slots only when it is due and no pass runs, a stop signal, a dry run, a hold or a missing step starts nothing, a pool with the size 0 or with no key runs until it is empty, a step that fails is said as pool-pass-failed, and the wiring gives claims the pool only with a size above 0, queues the heavy steps in the background as the slot pool, and the cleanup counts a room as live (ZLP-01 to ZLP-06) and an ended run whose tail is not done as live (ZLP-07), and the time of the next clone care stays when a reload builds the steps again (ZLP-08), and the size auto follows the team (ZLP-09), and with the key parallel the jobs of the pool may run beside each other (ZLP-10), and a claim that waits for a prepare lane leaves the pool one room at a time (ZLP-11)', () => {
  it('[ZLP-01] the pass starts when due, not again within everySeconds, and again after it (valid)', async () => {
    const context = contextOf({ step: quietStep });
    const memory = newMemory();
    const spawned = spawning(memory);
    launchPool(context, memory);
    await memory.pool.task?.done;
    launchPool(context, memory);
    expect(spawned.count()).toBe(1);
    memory.pool.lastPassAt = context.deps.clock.now() - 20_000;
    launchPool(context, memory);
    expect(spawned.count()).toBe(2);
  });

  it('[ZLP-02] a stop signal aborts the room that is made and starts nothing, and a dry run, a hold and a missing step start nothing (invalid)', () => {
    const memory = newMemory();
    const spawned = spawning(memory);
    const entry = entryOf();
    memory.pool.entries.set(entry.mark, entry);
    memory.signal = { kind: 'drain', by: undefined, reason: 'self-update', why: 'a stop' };
    launchPool(contextOf({ step: quietStep }), memory);
    expect(entry.flag.aborted).toBe(true);
    expect(spawned.count()).toBe(0);
    for (const patch of [
      { dryRun: true },
      { step: undefined },
      { state: sampleState({ hold: { at: '2026-12-23T10:00:00Z', by: 'breaker' } }) },
    ]) {
      const fresh = newMemory();
      const count = spawning(fresh);
      const { step = quietStep, ...rest } = { ...patch };
      launchPool(contextOf('step' in patch ? {} : { ...rest, step }), fresh);
      expect(count.count()).toBe(0);
    }
  });

  it.each([0, undefined])(
    '[ZLP-03] a size of %s runs the pass until the rooms of an earlier runner are gone, and then never again (valid)',
    async (size) => {
      const context = contextOf({ step: quietStep, size });
      const memory = newMemory();
      const spawned = spawning(memory);
      launchPool(context, memory);
      await memory.pool.task?.done;
      expect(spawned.count()).toBe(1);
      memory.pool.scanned = true;
      memory.pool.lastPassAt = undefined;
      launchPool(context, memory);
      expect(spawned.count()).toBe(1);
    },
  );

  it('[ZLP-04] a step that fails is said once as pool-pass-failed, and the next pass can start (exceptional)', async () => {
    const context = contextOf({
      step: () =>
        op<{ errors: StateError }>('failing-pass')(async (ctx) =>
          Promise.resolve(ctx.fail(new StateError({ message: 'no', file: 'f', problems: [] }))),
        ),
    });
    const memory = newMemory();
    spawning(memory);
    launchPool(context, memory);
    await memory.pool.task?.done;
    expect(context.log.events.map((event) => event.event)).toStrictEqual(['pool-pass-failed']);
    expect(memory.pool.task).toBeUndefined();
  });

  it('[ZLP-05] the wiring gives only the step with no key or a size of 0, and the step and the take of a claim above 0, and the heavy steps queue as the slot pool (valid, invalid)', async () => {
    const base = testDeps();
    const keysOf = (size: number | undefined): readonly string[] => {
      const c = wiringOf(base, size);
      return Object.keys({ ...roomPoolStepOf(c), ...takeRoomOf(c) });
    };
    expect(keysOf(undefined)).toStrictEqual(['roomPool']);
    expect(keysOf(0)).toStrictEqual(['roomPool']);
    expect(keysOf(2)).toStrictEqual(['roomPool', 'takeRoom']);
    const exec = poolPortsOf(wiringOf(base, 2)).execFor(entryOf());
    const ran = run(exec({ command: 'pnpm', args: ['install'], timeout: 1000 }));
    await base.clock.advance(0);
    await ran;
    const queued = base.log.events.filter((event) => event.event === 'heavy-queued');
    expect(queued.map((event) => event.slot)).toStrictEqual(['pool']);
  });

  it('[ZLP-06] the cleanup treats the path of a room as live while the pool holds it, and not after a claim took it (valid, invalid)', () => {
    const c = wiringOf(testDeps(), 2);
    const entry = entryOf();
    c.memory.pool.entries.set(entry.mark, entry);
    const ports = cleanupPortsOf(c, memoryFolder({}));
    expect(ports.live().has(PATH)).toBe(true);
    c.memory.pool.entries.delete(entry.mark);
    expect(ports.live().has(PATH)).toBe(false);
  });

  it('[ZLP-07] an ended run whose tail still removes its scratch worktrees counts as live for the cleanup, and as ended after the tail (valid, invalid)', async () => {
    const c = wiringOf(testDeps(), 2);
    const runID = 'octo/mbp/mbp-worker-1@20261221T100000Z';
    const folder = runFolderOf(c.commonDir, c.plan.config.scratchFolder, runID);
    const files = memoryFolder({ [`${folder}/${RUN_FILES.ended}`]: `${runID}\n` });
    const { standing } = startPruneOf(c, files);
    const idle = op('tail')(async () => Promise.resolve(undefined));
    c.memory.tasks.set(tailKey(runID), { done: run(idle), abort: () => undefined });
    expect(await run(standing(runID))).toMatchObject({ kind: 'ok', value: 'live' });
    c.memory.tasks.delete(tailKey(runID));
    expect(await run(standing(runID))).toMatchObject({ kind: 'ok', value: 'ended' });
  });

  it('[ZLP-08] steps that a reload builds again keep the time of the next clone care, so a reload never puts it off (valid)', async () => {
    const base = testDeps();
    const c = wiringOf(base, 2);
    const cloneCare = { everyHours: 6, mergedBranches: [], mergedBranchDays: 7 };
    const cared: WiringContext = {
      ...c,
      plan: { ...c.plan, config: { ...c.plan.config, cloneCare } },
    };
    const pass = async (): Promise<void> => {
      const care = housekeepingPortsOf(cared, memoryFolder({})).cloneCare;
      if (care !== undefined) await run(care());
    };
    const maintained = (): number =>
      base.git.calls.filter((call) => call.method === 'maintain').length;
    await pass();
    expect(maintained()).toBe(0);
    await base.clock.advance(3_600_000);
    await pass();
    expect(maintained()).toBe(1);
    await pass();
    expect(maintained()).toBe(1);
  });

  it('[ZLP-09] a size of auto gives half of the workers of the team, follows a changed team, keeps a number, and gives no pool with no key (valid, exceptional)', () => {
    const base = testDeps();
    const c = wiringOf(base, 2);
    const planOf = (workers: number) => ({
      answer: {
        ...c.plan.answer,
        lines: c.plan.answer.lines.map((line) => ({ ...line, workers })),
      },
      config: sampleConfig({ roomPool: { ...ON, size: 'auto' } }),
    });
    expect(roomPoolOf(planOf(44))).toStrictEqual({ ...ON, size: 22 });
    expect(roomPoolOf(planOf(5)).size).toBe(3);
    expect(roomPoolOf(c.plan).size).toBe(2);
    expect(roomPoolOf(wiringOf(base, undefined).plan).size).toBe(0);
    const auto: WiringContext = { ...c, plan: { ...c.plan, ...planOf(44) } };
    expect(poolPortsOf(auto).config.size).toBe(22);
    expect(Object.keys(takeRoomOf(auto))).toStrictEqual(['takeRoom']);
  });

  it('[ZLP-10] the jobs of the pool may run beside each other only with parallel over 1 (valid, invalid)', async () => {
    const besideWith = async (parallel: number): Promise<readonly unknown[]> => {
      const queued: HeavyRequest[] = [];
      const c = wiringOf(testDeps(), 2);
      const wired: WiringContext = {
        ...c,
        heavy: recordingQueue(queued),
        plan: { ...c.plan, config: { ...c.plan.config, roomPool: { ...ON, parallel } } },
      };
      const exec = poolPortsOf(wired).execFor(entryOf());
      await run(exec({ command: 'pnpm', args: ['install'], timeout: 1000 }));
      return queued.map((job) => job.beside);
    };
    expect(await besideWith(2)).toStrictEqual([true]);
    expect(await besideWith(1)).toStrictEqual([undefined]);
  });

  it('[ZLP-11] the pool asks the queue for a free prepare lane, and a queue that cannot tell bars nothing (valid, invalid)', () => {
    const asked: string[] = [];
    const laneWith = (spare: boolean | undefined): boolean | undefined => {
      const c = wiringOf(testDeps(), 2);
      const queue = recordingQueue([]);
      const heavy =
        spare === undefined
          ? queue
          : {
              ...queue,
              spare: (group: string) => {
                asked.push(group);
                return spare;
              },
            };
      return poolPortsOf({ ...c, heavy }).spareLane?.();
    };
    expect([laneWith(true), laneWith(false), laneWith(undefined)]).toStrictEqual([
      true,
      false,
      true,
    ]);
    expect(asked).toStrictEqual(['prepare', 'prepare']);
  });
});
