import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleKnowledge } from '@better-effect/zf-testkit';
import { keepCurrent } from '../src/loop-current.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, WiringContext } from '../src/loop-context.ts';
import { launchHousekeeping } from '../src/loop-housekeeping.ts';
import type { StopSignal } from '../src/steps.ts';
import { stepsOf } from '../src/wiring.ts';
import { build, drive } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps, testHeavy } from './support/context.ts';

function wiringOf(): WiringContext {
  const base = testDeps();
  return {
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
    commonDir: '/clone/.git',
  };
}

function loopContextOf(wiring: WiringContext): LoopContext {
  return {
    deps: { ...wiring.deps, steps: () => quietSteps() },
    plan: wiring.plan,
    core: wiring.core,
    tracker: wiring.tracker,
    git: wiring.git,
    cell: wiring.cell,
    knowledge: wiring.knowledge,
    steps: quietSteps(),
  };
}

const UPDATE: StopSignal = Object.freeze({
  kind: 'drain',
  by: undefined,
  reason: 'self-update',
  why: 'a newer runner is installed',
});

const BROKEN: StopSignal = Object.freeze({
  kind: 'now',
  by: 'breaker',
  reason: 'error',
  why: 'a breaker',
});

function seamsOf(memory: ReturnType<typeof newMemory>) {
  return {
    holdTask: memory.holdTask,
    housekeepingTask: memory.housekeepingTask,
    housekeepingAt: memory.housekeepingAt,
    dailyAt: memory.dailyAt,
    ledgerCounts: [...memory.ledgerCounts.entries()],
    clockAt: memory.clockAt,
    selfUpdateSaid: memory.selfUpdateSaid,
    baseCheckAt: memory.baseCheckAt,
    laggingSince: memory.laggingSince,
    startLinePending: memory.startLinePending,
    newerSaidAt: memory.newerSaidAt,
    healFailedAt: memory.healFailedAt,
    startCheckFailedAt: memory.startCheckFailedAt,
  };
}

describe('loop alive seams: unit tests generated from this BDD description: Given a loop with the self-update step, the housekeeping seam and the keep-current seam, When it ticks, Then it asks the self-update step with the clock on every tick, a drain with reason self-update ends it with that reason, a stronger stop wins, and the keep-current stub changes nothing', () => {
  it('[ADAL-01] every tick asks selfUpdateDue with the clock, and an answer of undefined lets the loop run on (valid)', async () => {
    const nows: number[] = [];
    const parts = build({
      selfUpdateDue: (input) => {
        nows.push(input.now);
        return done(undefined);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => nows.length >= 3)).toBe(true);
    expect(driven.end()).toBeUndefined();
    expect(nows.every((now, index) => index === 0 || now >= (nows[index - 1] ?? 0))).toBe(true);
    expect(nows[0]).toBeGreaterThan(0);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADAL-02] a drain signal with reason self-update ends the loop with that reason (valid)', async () => {
    const parts = build({ selfUpdateDue: () => done(UPDATE) });
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.reason).toBe('self-update');
  });

  it('[ADAL-03] a stronger stop signal beats the self-update drain (invalid)', async () => {
    const parts = build({
      selfUpdateDue: () => done(UPDATE),
      capsReached: () => BROKEN,
    });
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.reason).toBe('error');
  });

  it('[ADAL-04] the wired selfUpdateDue gives undefined while no self-update record lives (valid)', async () => {
    const steps = stepsOf(wiringOf());
    const answer = await run(steps.selfUpdateDue({ now: 1_000 }), {}, {});
    expect(answer.kind).toBe('ok');
    expect(answer.kind === 'ok' ? answer.value : 'failed').toBeUndefined();
  });

  it('[ADAL-05] keepCurrent in a run pinned with --base-ref and with no START line waiting changes only the clock reading of the memory (valid)', () => {
    const wiring = wiringOf();
    const pinned = { ...wiring.plan, flags: { ...wiring.plan.flags, pinnedBase: true } };
    const memory = newMemory();
    const before = seamsOf(memory);
    keepCurrent(loopContextOf({ ...wiring, plan: pinned }), memory);
    expect(memory.clockAt).toBeDefined();
    expect({ ...seamsOf(memory), clockAt: undefined }).toStrictEqual(before);
    expect(memory.signal.kind).toBe('none');
  });

  it('[ADAL-06] launchHousekeeping starts the first pass at the first call, as a task beside the slots (valid)', () => {
    const wiring = wiringOf();
    const memory = newMemory();
    memory.spawn = (work) => ({ done: run(work), abort: () => undefined });
    launchHousekeeping(loopContextOf(wiring), memory);
    expect(memory.housekeepingTask).toBeDefined();
    expect(memory.tasks.size).toBe(0);
  });

  it('[ADAL-07] a new memory carries every seam field with its inert value (valid)', () => {
    const memory = newMemory();
    expect(seamsOf(memory)).toStrictEqual({
      holdTask: undefined,
      housekeepingTask: undefined,
      housekeepingAt: undefined,
      dailyAt: undefined,
      ledgerCounts: [],
      clockAt: undefined,
      selfUpdateSaid: false,
      baseCheckAt: undefined,
      laggingSince: undefined,
      startLinePending: false,
      newerSaidAt: undefined,
      healFailedAt: undefined,
      startCheckFailedAt: undefined,
    });
  });
});
