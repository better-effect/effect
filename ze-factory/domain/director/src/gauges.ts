import { DEFAULT_GAUGES, slotParked } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import type { LoopLag } from '@better-effect/zf-ports';
import { holdsOf } from '@better-effect/zf-state';
import type { LoopContext, LoopMemory } from './loop-context.ts';

const SECOND_MS = 1000;

function slotGauge(context: LoopContext): Readonly<Record<string, number>> {
  const state = context.cell.get();
  const holds = holdsOf(state);
  const wide = state.hold !== null || holds.some((each) => each.scope === 'runner');
  const busy = state.slots.filter((record) => record.run !== null).length;
  const held = state.slots.filter(
    (record) =>
      record.run === null &&
      (wide ||
        slotParked(holds, record.slot) ||
        holds.some((each) => each.scope === `vendor:${record.harness}`)),
  ).length;
  const total = state.slots.length;
  return { total, busy, free: total - busy - held, held };
}

function laneGauge(context: LoopContext): Readonly<Record<string, JSONValue>> {
  const depths = context.heavy?.depths?.() ?? [];
  return Object.fromEntries(depths.map(({ group, ...depth }) => [group, depth]));
}

function ghGauge(context: LoopContext): Readonly<Record<string, number>> {
  const { deps, tracker } = context;
  const { remaining, graphqlRemaining } = tracker.budget?.() ?? {};
  return {
    total: deps.ghCalls?.() ?? 0,
    inFlight: deps.calls?.inFlight() ?? 0,
    ...(remaining === undefined ? {} : { remaining }),
    ...(graphqlRemaining === undefined ? {} : { graphqlRemaining }),
  };
}

export function gaugesOf(
  context: LoopContext,
  memory: LoopMemory,
  lag: LoopLag,
): Readonly<Record<string, JSONValue>> {
  const { at, ms } = memory.tickNote;
  const now = context.deps.clock.now();
  return {
    slots: slotGauge(context),
    lanes: laneGauge(context),
    gh: ghGauge(context),
    tick: { tick: memory.tick, ms, sinceMs: at === undefined ? 0 : Math.max(0, now - at) },
    loop: { ...lag },
    children: context.deps.children?.() ?? 0,
  };
}

function noteCallTimes(context: LoopContext): void {
  const batch = context.deps.calls?.drain();
  if (batch === undefined) return;
  context.deps.log.event({ event: 'call-times', detail: { ...batch } });
}

export function startGauges(context: LoopContext, memory: LoopMemory): () => void {
  const { log, probe } = context.deps;
  const { everySeconds } = context.plan.config.gauges ?? DEFAULT_GAUGES;
  if (probe === undefined || everySeconds === 0) return () => undefined;
  const stop = probe.start({
    everyMs: everySeconds * SECOND_MS,
    onSample: (lag) => {
      memory.tickNote.lagMs = lag.max;
      log.event({ event: 'gauges', detail: gaugesOf(context, memory, lag) });
      noteCallTimes(context);
    },
    onBlocked: (block) => {
      log.event({ event: 'loop-blocked', detail: { ...block } });
    },
  });
  return () => {
    stop();
    noteCallTimes(context);
  };
}
