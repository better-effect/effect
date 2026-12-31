import type { Clock } from '@better-effect/kernel';
import { opMeter, opTimesOf } from '@better-effect/zf-model';
import type { OpMeter } from '@better-effect/zf-model';
import type { ClaimStep } from '@better-effect/zf-claims';
import { timeOf } from './loop-run.ts';
import { noteStartTiming } from './start-timing.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const PASS_NOTE_MS = 1000;

export function passMeter(clock: Clock): OpMeter {
  let last = 0;
  return opMeter(() => {
    last = timeOf(clock) ?? last;
    return last;
  });
}

export function noteTickTimes(
  context: Pick<LoopContext, 'deps'>,
  memory: LoopMemory,
  meter: OpMeter,
): void {
  const { tick, tickNote } = memory;
  const times = opTimesOf(meter);
  tickNote.at = times.from;
  tickNote.ms = times.totalMs;
  if (times.totalMs < PASS_NOTE_MS) return;
  context.deps.log.event({ event: 'tick-times', detail: { tick, ...times } });
}

export function noteClaimTimes(
  context: Pick<LoopContext, 'deps'>,
  meter: OpMeter,
  claimed: number,
): void {
  const times = opTimesOf(meter);
  if (claimed === 0 && times.totalMs < PASS_NOTE_MS) return;
  context.deps.log.event({ event: 'claim-times', detail: { claimed, ...times } });
}

const START_STEPS: Readonly<Partial<Record<ClaimStep, string>>> = Object.freeze({
  'claim:slots': 'slots-probed',
  'claim:board': 'board-read',
});

export function noteWalkStep(
  context: Pick<LoopContext, 'deps'>,
  memory: LoopMemory,
  input: { readonly meter: OpMeter; readonly step: ClaimStep },
): void {
  const name = START_STEPS[input.step];
  if (name === undefined) return;
  const [, offset] = input.meter.spans().at(-1) ?? [name, 0];
  noteStartTiming(context, memory, name, {}, input.meter.startedAt + offset);
}
