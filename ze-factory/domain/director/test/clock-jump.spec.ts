import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { isoOf, startedHold } from '@better-effect/zf-model';
import type { DirectorState, HoldCause, StateError } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import { clockStep, freedState } from '../src/clock-jump.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory } from '../src/loop-context.ts';
import { quietSteps } from './support/quiet-steps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const SECOND = 1000;
const HOUR = 3_600_000;
const POLICY = { baseMs: 60_000, maxMs: 600_000 };
const LATER = '2099-01-01T00:00:00.000Z';

interface Rig {
  readonly parts: TestDeps;
  readonly memory: LoopMemory;
  readonly context: LoopContext;
  readonly pending: Promise<unknown>[];
  readonly move: (wallMs: number, monoMs: number) => void;
}

function withHolds(causes: readonly HoldCause[]): DirectorState {
  const base = sampleState({
    counters: {
      runs: 0,
      prsOpened: 0,
      failedAt: [],
      environmentEnds: [{ at: LATER, cause: 'tool' }],
    },
  });
  let holds = holdsOf(base);
  for (const cause of causes) {
    holds = startedHold(holds, { scope: 'runner', cause, evidence: cause, now: 1, policy: POLICY });
  }
  return { ...base, holds: holds.map((record) => ({ ...record, nextProbeAt: LATER })) };
}

function rig(options: { readonly mono?: boolean; readonly state?: DirectorState } = {}): Rig {
  const parts = testDeps(options.state === undefined ? {} : { state: options.state });
  let wall = 1_000_000;
  let mono = 500;
  const clock: Clock = {
    now: () => wall,
    sleep: parts.clock.sleep,
    ...(options.mono === false ? {} : { monotonic: () => mono }),
  };
  const memory = newMemory();
  const pending: Promise<unknown>[] = [];
  memory.start = (_key: string, step: Op<void, StateError>): void => {
    pending.push(run(step));
  };
  const context: LoopContext = {
    deps: { ...parts.deps, clock, steps: () => quietSteps() },
    plan: parts.plan,
    core: parts.core,
    tracker: parts.tracker,
    git: parts.git,
    cell: parts.cell,
    knowledge: sampleKnowledge(),
    steps: quietSteps(),
  };
  return {
    parts,
    memory,
    context,
    pending,
    move: (wallMs, monoMs) => {
      wall += wallMs;
      mono += monoMs;
    },
  };
}

function jumps(target: Rig) {
  return target.parts.log.events.filter((event) => event.event === 'clock-jump');
}

function probeOf(target: Rig, cause: HoldCause): string | undefined {
  return holdsOf(target.parts.cell.get()).find((record) => record.cause === cause)?.nextProbeAt;
}

describe('clock jump: unit tests generated from this BDD description: Given a loop whose wall clock and monotonic clock are read every tick, When the wall time moves more than three ticks beyond the monotonic time, Then the event clock-jump is logged, a forward jump over the lease makes the runner holds environment, tracker-down and git-remote-down due at once and clears the environment ends in one cell update, a short or backward jump frees nothing, and a clock with no monotonic reading does nothing', () => {
  it('[ADCJ-01] an 8 hour forward jump logs clock-jump and makes the three causes due now, and the other holds stay (valid)', async () => {
    const target = rig({
      state: withHolds(['environment', 'tracker-down', 'git-remote-down', 'credentials']),
    });
    clockStep(target.context, target.memory);
    target.move(8 * HOUR + 15 * SECOND, 15 * SECOND);
    clockStep(target.context, target.memory);
    await Promise.all(target.pending);
    expect(jumps(target)).toStrictEqual([
      { event: 'clock-jump', detail: { wallMs: 8 * HOUR + 15 * SECOND, monoMs: 15 * SECOND } },
    ]);
    const now = isoOf(1_000_000 + 8 * HOUR + 15 * SECOND);
    expect(probeOf(target, 'environment')).toBe(now);
    expect(probeOf(target, 'tracker-down')).toBe(now);
    expect(probeOf(target, 'git-remote-down')).toBe(now);
    expect(probeOf(target, 'credentials')).toBe(LATER);
    expect(target.parts.cell.get().counters.environmentEnds).toStrictEqual([]);
  });

  it('[ADCJ-02] a gap of 30 seconds against 15 seconds of monotonic time logs nothing (invalid)', async () => {
    const target = rig({ state: withHolds(['environment']) });
    clockStep(target.context, target.memory);
    target.move(30 * SECOND, 15 * SECOND);
    clockStep(target.context, target.memory);
    await Promise.all(target.pending);
    expect(jumps(target)).toStrictEqual([]);
    expect(probeOf(target, 'environment')).toBe(LATER);
  });

  it('[ADCJ-03] a clock with no monotonic reading logs nothing and keeps no reading (exceptional)', () => {
    const target = rig({ mono: false });
    clockStep(target.context, target.memory);
    target.move(8 * HOUR, 0);
    clockStep(target.context, target.memory);
    expect(jumps(target)).toStrictEqual([]);
    expect(target.memory.clockAt).toBeUndefined();
  });

  it('[ADCJ-04] a jump of ten minutes logs clock-jump but frees nothing, because it is under the lease (valid)', async () => {
    const target = rig({ state: withHolds(['environment']) });
    clockStep(target.context, target.memory);
    target.move(10 * 60 * SECOND, 0);
    clockStep(target.context, target.memory);
    await Promise.all(target.pending);
    expect(jumps(target)).toHaveLength(1);
    expect(probeOf(target, 'environment')).toBe(LATER);
    expect(target.parts.cell.get().counters.environmentEnds).toHaveLength(1);
  });

  it('[ADCJ-05] a backward jump of two hours logs clock-jump and frees nothing (exceptional)', async () => {
    const target = rig({ state: withHolds(['environment']) });
    clockStep(target.context, target.memory);
    target.move(-2 * HOUR, 15 * SECOND);
    clockStep(target.context, target.memory);
    await Promise.all(target.pending);
    expect(jumps(target)).toHaveLength(1);
    expect(probeOf(target, 'environment')).toBe(LATER);
  });

  it('[ADCJ-06] a state with no holds and no environment ends keeps its shape (valid)', () => {
    const state = sampleState();
    const after = freedState(state, 5);
    expect(after.holds).toBeUndefined();
    expect(after.counters.environmentEnds).toBeUndefined();
  });
});
