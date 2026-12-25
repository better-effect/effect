import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isoOf, LEASE_MS, TICK_MS } from '@better-effect/zf-model';
import type { DirectorState, HoldRecord, StateError } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const JUMP_LIMIT_MS = 3 * TICK_MS;
const JUMP_KEY = 'clock-jump';
const FREED_CAUSES: readonly string[] = Object.freeze([
  'environment',
  'tracker-down',
  'git-remote-down',
]);

export function jumpOf(
  before: { readonly wall: number; readonly mono: number },
  wall: number,
  mono: number,
): number {
  return wall - before.wall - (mono - before.mono);
}

function freed(record: HoldRecord, now: number): HoldRecord {
  const mayFree = record.scope === 'runner' && FREED_CAUSES.includes(record.cause);
  return mayFree && !record.probing ? { ...record, nextProbeAt: isoOf(now) } : record;
}

export function freedState(state: DirectorState, now: number): DirectorState {
  const holds = state.holds?.map((record) => freed(record, now));
  const ends = state.counters.environmentEnds;
  const counters = ends === undefined ? state.counters : { ...state.counters, environmentEnds: [] };
  return {
    ...state,
    counters,
    ...(holds === undefined ? {} : { holds }),
  };
}

function freeHolds(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('clock-jump-free')(async (task) => {
    await task.use(context.cell.update((state) => freedState(state, now)));
  });
}

function launch(context: LoopContext, memory: LoopMemory, now: number): void {
  memory.start(JUMP_KEY, freeHolds(context, now));
}

export function clockStep(context: LoopContext, memory: LoopMemory): void {
  const { clock } = context.deps;
  const mono = clock.monotonic?.();
  if (mono === undefined) return;
  const wall = clock.now();
  const before = memory.clockAt;
  memory.clockAt = { wall, mono };
  if (before === undefined) return;
  const jump = jumpOf(before, wall, mono);
  if (Math.abs(jump) <= JUMP_LIMIT_MS) return;
  context.deps.log.event({
    event: 'clock-jump',
    detail: { wallMs: wall - before.wall, monoMs: mono - before.mono },
  });
  if (jump > LEASE_MS && !memory.tasks.has(JUMP_KEY)) launch(context, memory, wall);
}
