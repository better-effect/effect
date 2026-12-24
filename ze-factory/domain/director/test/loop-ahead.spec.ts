import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError, serialLock } from '@better-effect/zf-model';
import { sampleConfig, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import { candidatePortsOf } from '../src/wiring-deps.ts';
import { launchAhead } from '../src/loop-ahead.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, WiringContext } from '../src/loop-context.ts';
import type { AheadReport } from '../src/ahead-state.ts';
import type { StopSignal, Steps } from '../src/steps.ts';
import { aheadPortsOf, adoptOf, prepareAheadStepOf } from '../src/wiring-ahead.ts';
import { cleanupPortsOf } from '../src/wiring-housekeeping.ts';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { testDeps, testHeavy } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const REPORT: AheadReport = { made: 0, dropped: 0, held: undefined };
const ON = {
  count: 2,
  states: ['red', 'green'],
  everySeconds: 120,
  maxAgeMinutes: 180,
  minFreeGb: 1,
} as const;

function contextOf(
  patch: {
    readonly count?: number;
    readonly dryRun?: boolean;
    readonly state?: ReturnType<typeof sampleState>;
    readonly step?: Steps['prepareAhead'];
  } = {},
): LoopContext & { readonly log: ReturnType<typeof testDeps>['log'] } {
  const base = testDeps({
    ...(patch.state === undefined ? {} : { state: patch.state }),
  });
  const config = sampleConfig({ prepareAhead: { ...ON, count: patch.count ?? 2 } });
  const plan = {
    ...base.plan,
    config,
    flags: { ...base.plan.flags, dryRun: patch.dryRun ?? false },
  };
  const steps: Steps = {
    ...quietSteps(),
    ...(patch.step === undefined ? {} : { prepareAhead: patch.step }),
  };
  return {
    deps: { ...base.deps, steps: () => steps },
    plan,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    steps,
    log: base.log,
  };
}

function wiringOf(base: ReturnType<typeof testDeps>, count: number | undefined): WiringContext {
  return {
    plan: {
      ...base.plan,
      config: sampleConfig(count === undefined ? {} : { prepareAhead: { ...ON, count } }),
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

function spawning(memory: ReturnType<typeof newMemory>): { readonly count: () => number } {
  let count = 0;
  memory.spawn = (work) => {
    count += 1;
    return { done: run(work), abort: () => undefined };
  };
  return { count: () => count };
}

const STOP: StopSignal = Object.freeze({
  kind: 'drain',
  by: undefined,
  reason: 'self-update',
  why: 'a stop',
});

describe('loop ahead: unit tests generated from this BDD description: Given a loop context with the prepare ahead config and a step that makes the trees, When the loop launches the ahead pass at a tick, Then the pass starts as a task beside the slots only when it is due, no task runs and no stop signal, dry run, hold or off config is there, a stop signal sets the abort flag of a tree that is made and starts nothing, a step that fails is said once as ahead-failed, and the wiring builds the step and the adopt port only when the count is above 0, with the heavy steps of the pass queued as the ahead slot, and the cleanup counts the path of an ahead tree as live', () => {
  it('[ADAD-14] the pass starts once when due, not again while it runs, and again after everySeconds (valid)', async () => {
    let started = 0;
    const context = contextOf({
      step: () => {
        started += 1;
        return op('fake-pass')(async () => Promise.resolve(REPORT));
      },
    });
    const memory = newMemory();
    const spawned = spawning(memory);
    launchAhead(context, memory);
    await memory.ahead.task?.done;
    expect(spawned.count()).toBe(1);
    expect(started).toBe(1);
    launchAhead(context, memory);
    expect(spawned.count()).toBe(1);
    memory.ahead.lastPassAt = context.deps.clock.now() - 121_000;
    launchAhead(context, memory);
    expect(spawned.count()).toBe(2);
  });

  it('[ADAD-15] a stop signal sets the abort flag of a tree that is made and starts nothing, and a dry run, a hold, a count of 0, a running task and a missing step start nothing (invalid, exceptional)', () => {
    const step = (): Op<AheadReport, StateError> =>
      op('fake-pass')(async () => Promise.resolve(REPORT));
    const memory = newMemory();
    const spawned = spawning(memory);
    memory.ahead.entries.set(7, {
      issue: 7,
      state: 'red',
      branch: 'issue-7',
      mark: 'octo/mbp/ahead@20261223T100000Z',
      since: 0,
      status: 'making',
      path: undefined,
      sha: undefined,
      urgent: false,
      flag: { aborted: false },
    });
    memory.signal = STOP;
    launchAhead(contextOf({ step }), memory);
    expect(memory.ahead.entries.get(7)?.flag.aborted).toBe(true);
    expect(spawned.count()).toBe(0);
    for (const context of [
      contextOf({ step, dryRun: true }),
      contextOf({ step, count: 0 }),
      contextOf({}),
      contextOf({
        step,
        state: sampleState({ hold: { at: '2026-12-23T10:00:00Z', by: 'breaker' } }),
      }),
    ]) {
      const fresh = newMemory();
      const count = spawning(fresh);
      launchAhead(context, fresh);
      expect(count.count()).toBe(0);
    }
    let hold: (value: AheadReport) => void = () => undefined;
    const pending = new Promise<AheadReport>((resolve) => {
      hold = resolve;
    });
    const endless = contextOf({ step: () => op('endless-pass')(async () => pending) });
    const busy = newMemory();
    const counted = spawning(busy);
    launchAhead(endless, busy);
    busy.ahead.lastPassAt = undefined;
    launchAhead(endless, busy);
    expect(counted.count()).toBe(1);
    hold(REPORT);
  });

  it('[ADAD-16] a step that fails is said once as ahead-failed with the cut problem (exceptional)', async () => {
    const context = contextOf({
      step: () =>
        op<{ errors: StateError }>('failing-pass')(async (ctx) =>
          Promise.resolve(
            ctx.fail(new StateError({ message: 'x'.repeat(500), file: 'f', problems: [] })),
          ),
        ),
    });
    const memory = newMemory();
    spawning(memory);
    launchAhead(context, memory);
    await memory.ahead.task?.done;
    const failed = context.log.events.filter((event) => event.event === 'ahead-failed');
    expect(failed).toHaveLength(1);
    expect(JSON.stringify(failed[0]?.detail)).toBe(JSON.stringify({ problem: 'x'.repeat(300) }));
  });

  it('[ADAD-17] the wiring gives no step and no adopt port with no prepareAhead key or a count of 0, and both with a count above 0, and the ahead exec queues as the ahead slot (valid, invalid)', async () => {
    const base = testDeps();
    const wiring = (count: number | undefined): WiringContext => wiringOf(base, count);
    for (const none of [wiring(undefined), wiring(0)]) {
      expect(prepareAheadStepOf(none, candidatePortsOf(none))).toBeUndefined();
      expect(adoptOf(none)).toBeUndefined();
    }
    const on = wiring(2);
    expect(prepareAheadStepOf(on, candidatePortsOf(on))).toBeDefined();
    expect(adoptOf(on)).toBeDefined();
    const ports = aheadPortsOf(on, candidatePortsOf(on));
    const entry = {
      issue: 7,
      state: 'red' as const,
      branch: 'issue-7',
      mark: 'm',
      since: 0,
      status: 'making' as const,
      path: undefined,
      sha: undefined,
      urgent: false,
      flag: { aborted: false },
    };
    const ran = run(ports.execFor(entry)({ command: 'pnpm', args: ['install'], timeout: 1000 }));
    await base.clock.advance(0);
    await ran;
    const queued = base.log.events.filter((event) => event.event === 'heavy-queued');
    expect(queued.map((event) => event.slot)).toStrictEqual(['ahead']);
  });

  it('[ADAD-18] the cleanup treats the path of an ahead tree as live, so a pass does not examine it, and a tree that left the registry is no longer live (valid, invalid)', () => {
    const base = testDeps();
    const c = wiringOf(base, 2);
    const path = '/main/.worktrees/red-7';
    c.memory.ahead.entries.set(7, {
      issue: 7,
      state: 'red',
      branch: 'issue-7',
      mark: 'octo/mbp/ahead@20261223T100000Z',
      since: 0,
      status: 'ready',
      path,
      sha: undefined,
      urgent: false,
      flag: { aborted: false },
    });
    const ports = cleanupPortsOf(c, memoryFolder({}));
    expect(ports.live().has(path)).toBe(true);
    c.memory.ahead.entries.delete(7);
    expect(ports.live().has(path)).toBe(false);
  });
});
