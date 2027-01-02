import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_READY_BUFFER, StateError, serialLock } from '@better-effect/zf-model';
import type { ReadyBufferConfig, TrackerError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { candidateRig, redIssue, sampleClaimed, twoSlots } from '@better-effect/zf-claims/testkit';
import { SAMPLE_SLOT, sampleConfig, sampleKnowledge, stopper } from '@better-effect/zf-testkit';
import { launchReady } from '../src/loop-ready.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory, WiringContext } from '../src/loop-context.ts';
import { levelOf } from '../src/ready-state.ts';
import type { ReadyReport } from '../src/ready-state.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { orderWithKit, readyStepOf } from '../src/wiring-ready.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { quietSteps } from './support/quiet-steps.ts';

const ISSUE = 7;
const READ_MS = 2000;
const CHECK_MS = 14_000;
const STEP_MS = 100;
const STEPS = 1000;
const TURNS = 200;
const ON: ReadyBufferConfig = { ...DEFAULT_READY_BUFFER, size: 2 };
const MAIN = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const REPORT: ReadyReport = { made: 0, refreshed: 0, dropped: 0, level: 0 };
const BASE = { mainSha: MAIN, dirty: [], newerSelf: false };

function world(readyBuffer: ReadyBufferConfig | undefined) {
  const r = candidateRig({
    state: twoSlots(),
    numbers: [ISSUE],
    issues: [redIssue(ISSUE, ['stage:plan'])],
  });
  const main = { sha: MAIN };
  const base = testDeps({ git: { remote: { 'origin/main': MAIN } } });
  const checks: string[] = [];
  const slow = async (ms: number): Promise<void> => r.clock.sleep(ms);
  const tracker: WiringContext['tracker'] = {
    ...base.tracker,
    ...r.tracker,
    bodyHistory: (issue) =>
      op<{ errors: TrackerError }>('slow-history')(async (ctx) => {
        await slow(READ_MS);
        return ctx.use(r.tracker.bodyHistory(issue));
      }),
  };
  const exec: Exec = (input) =>
    op('slow-check')(async () => {
      if (input.args.some((arg) => arg.includes('plan-base-check'))) {
        checks.push(input.cwd ?? '');
        await slow(CHECK_MS);
      }
      return { code: 0, stdout: 'plan-base-check: ok', stderr: '' };
    });
  const git = {
    ...base.git,
    revParse: () => op('main-head')(async () => Promise.resolve(main.sha)),
  };
  const config = sampleConfig({
    roomPrepareStages: [],
    ...(readyBuffer === undefined ? {} : { readyBuffer }),
  });
  const c: WiringContext = {
    plan: { ...base.plan, config },
    deps: { ...base.deps, clock: r.clock, exec },
    core: base.core,
    tracker,
    git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy({ clock: r.clock, log: base.log }),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, r, main, checks, log: base.log };
}

type World = ReturnType<typeof world>;

async function finished<T>(w: World, work: Op<T, StateError>): Promise<number> {
  const from = w.r.clock.now();
  const ends = new Set<string>();
  const open = (): boolean => ends.size === 0;
  const watchRun = async () => {
    const settled = await run(work, {}, { clock: w.r.clock });
    ends.add(settled.kind);
    return settled;
  };
  const running = watchRun();
  for (let step = 0; step < STEPS && open(); step += 1) {
    for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
    if (open()) await w.r.clock.advance(STEP_MS);
  }
  const ended = await running;
  expect(ended.kind).toBe('ok');
  return w.r.clock.now() - from;
}

function order(w: World): Op<unknown, StateError> {
  const claimed = sampleClaimed({ slot: SAMPLE_SLOT, issue: ISSUE, state: 'plan' });
  const { signal } = stopper();
  return orderWithKit(w.c, prepareContextOf(w.c, { claimed, base: BASE, signal }), claimed);
}

function fill(w: World): Op<unknown, StateError> {
  const step = readyStepOf(w.c, w.r.ports).readyBuffer;
  if (step === undefined) {
    return op<{ errors: StateError }>('no-step')(async (ctx) =>
      Promise.resolve(ctx.fail(new StateError({ message: 'off', file: 'x', problems: ['off'] }))),
    );
  }
  return step({ now: w.r.clock.now() });
}

function eventNames(w: World): readonly string[] {
  return w.log.events.map((event) => event.event).filter((name) => name.startsWith('ready-'));
}

function loopOf(w: World, step: () => Op<ReadyReport, StateError>): LoopContext {
  const steps = { ...quietSteps(), readyBuffer: step };
  return { ...w.c, deps: { ...w.c.deps, steps: () => steps }, steps };
}

function spawning(memory: LoopMemory): { readonly count: () => number } {
  let count = 0;
  memory.spawn = (work) => {
    count += 1;
    return { done: run(work), abort: () => undefined };
  };
  return { count: () => count };
}

describe('ready buffer replay: unit tests generated from this BDD description: Given a plan item whose tracker reads take 2 s and whose base check takes 14 s, When a slot claims it with and without a ready item, Then the order of a ready item comes in under a second and tells the saved time, an item with no kit takes the whole time, a new head of main makes only the base check run again, the check of the pass is a background job of the short group, the switch off changes nothing, and the loop starts the pass only when it is due and no stop, dry run or running pass is there', () => {
  it('[RDY-01] without a ready item the order waits for the reads and the check (valid)', async () => {
    const w = world(ON);
    expect(await finished(w, order(w))).toBeGreaterThanOrEqual(READ_MS + CHECK_MS);
    expect(eventNames(w)).toStrictEqual(['ready-missed']);
    expect(w.checks).toHaveLength(1);
  });

  it('[RDY-02] with a ready item the same order takes under a second, runs no check and tells the saved time (valid)', async () => {
    const w = world(ON);
    await finished(w, fill(w));
    expect(levelOf(w.c.memory.ready)).toBe(1);
    expect(w.checks).toStrictEqual([w.c.plan.mainClone]);
    expect(await finished(w, order(w))).toBeLessThan(1000);
    expect(w.checks).toHaveLength(1);
    expect(eventNames(w)).toStrictEqual(['ready-made', 'ready-adopted']);
    const adopted = w.log.events.find((event) => event.event === 'ready-adopted');
    expect(adopted?.detail?.['savedMs']).toBeGreaterThanOrEqual(READ_MS + CHECK_MS);
  });

  it('[RDY-03] when main moved after the fill, only the base check runs again (invalid)', async () => {
    const w = world(ON);
    await finished(w, fill(w));
    w.main.sha = MOVED;
    const took = await finished(w, order(w));
    expect(took).toBeGreaterThanOrEqual(CHECK_MS);
    expect(took).toBeLessThan(READ_MS + CHECK_MS);
    expect(w.checks).toHaveLength(2);
  });

  it('[RDY-08] the check of the pass takes a short lane as a background job, and the check of a claimed run takes none (valid, invalid)', async () => {
    const w = world(ON);
    await finished(w, fill(w));
    const queued = w.log.events.filter((event) => event.event === 'heavy-queued');
    expect(queued.map((event) => event.detail)).toMatchObject([{ kind: 'upkeep', group: 'short' }]);
    const alone = world(ON);
    await finished(alone, order(alone));
    expect(alone.checks).toHaveLength(1);
    expect(alone.log.events.some((event) => event.event === 'heavy-queued')).toBe(false);
  });

  it('[RDY-04] with no readyBuffer key there is no step and no event, and the order is as before (invalid)', async () => {
    const w = world(undefined);
    expect(readyStepOf(w.c, w.r.ports)).toStrictEqual({});
    expect(await finished(w, order(w))).toBeGreaterThanOrEqual(READ_MS + CHECK_MS);
    expect(eventNames(w)).toStrictEqual([]);
  });

  it('[RDY-05] the loop starts the pass once when due and again after everySeconds (valid)', async () => {
    const w = world(ON);
    const { memory } = w.c;
    const spawned = spawning(memory);
    const context = loopOf(w, () => op('fake-pass')(async () => Promise.resolve(REPORT)));
    launchReady(context, memory);
    launchReady(context, memory);
    expect(spawned.count()).toBe(1);
    await memory.ready.task?.done;
    launchReady(context, memory);
    expect(spawned.count()).toBe(1);
    memory.ready.lastPassAt = w.r.clock.now() - ON.everySeconds * 1000;
    launchReady(context, memory);
    expect(spawned.count()).toBe(2);
  });

  it('[RDY-06] a stop signal empties the buffer and starts nothing, and a size of 0 starts nothing (invalid)', async () => {
    const w = world(ON);
    await finished(w, fill(w));
    const { memory } = w.c;
    const spawned = spawning(memory);
    const context = loopOf(w, () => op('fake-pass')(async () => Promise.resolve(REPORT)));
    memory.signal = { kind: 'drain', by: undefined, reason: 'self-update', why: 'a stop' };
    launchReady(context, memory);
    expect(memory.ready.entries.size).toBe(0);
    memory.signal = newMemory().signal;
    const off = world({ ...ON, size: 0 });
    launchReady(
      loopOf(off, () => op('x')(async () => Promise.resolve(REPORT))),
      memory,
    );
    expect(spawned.count()).toBe(0);
  });

  it('[RDY-07] a pass that fails is said once and the next pass can start (exceptional)', async () => {
    const w = world(ON);
    const { memory } = w.c;
    spawning(memory);
    const context = loopOf(w, () =>
      op<{ errors: StateError }>('bad-pass')(async (ctx) =>
        Promise.resolve(ctx.fail(new StateError({ message: 'broke', file: 'x', problems: ['x'] }))),
      ),
    );
    launchReady(context, memory);
    await memory.ready.task?.done;
    expect(eventNames(w)).toStrictEqual(['ready-pass-failed']);
    expect(memory.ready.task).toBeUndefined();
  });
});
