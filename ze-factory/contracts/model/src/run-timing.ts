import { spansLength, withSpan } from './wait-spans.ts';
import type { WaitSpan } from './wait-spans.ts';

export interface StepMark {
  readonly step: string;
  readonly at: string;
}

export interface StepSpan {
  readonly step: string;
  readonly seconds: number;
}

export interface RunTiming {
  readonly stageSince: string | null;
  readonly round: number | null;
  readonly roundSentAt: string | null;
  readonly agentMs: number;
  readonly gatesMs: number;
  readonly heavyWaitMs: number;
  readonly waits?: readonly WaitSpan[];
  readonly refusedGate: string | null;
  readonly steps: readonly StepMark[];
}

const MS_PER_SECOND = 1000;
const MILLISECONDS: Readonly<RegExp> = Object.freeze(/\.\d{3}Z$/u);

function timeOf(text: string): number {
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : Number.NaN;
}

function spanMs(from: string, to: number): number {
  const span = to - timeOf(from);
  return Number.isFinite(span) && span > 0 ? span : 0;
}

function atLeastZero(ms: number): number {
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function secondsOf(ms: number): number {
  return Math.round(atLeastZero(ms) / MS_PER_SECOND);
}

export function isoSecondsOf(time: number): string {
  return new Date(time).toISOString().replace(MILLISECONDS, 'Z');
}

export function freshTiming(step: string, at: string): RunTiming {
  return {
    stageSince: null,
    round: null,
    roundSentAt: null,
    agentMs: 0,
    gatesMs: 0,
    heavyWaitMs: 0,
    refusedGate: null,
    steps: [{ step, at }],
  };
}

export function withStep(
  timing: RunTiming | undefined,
  step: string,
  at: string,
): RunTiming | undefined {
  if (timing === undefined || timing.steps.at(-1)?.step === step) return timing;
  return { ...timing, steps: [...timing.steps, { step, at }] };
}

export function roundOpened(timing: RunTiming | undefined, at: string): RunTiming | undefined {
  if (timing?.roundSentAt !== null) return timing;
  return { ...timing, roundSentAt: at };
}

export function roundClosed(timing: RunTiming | undefined, now: number): RunTiming | undefined {
  if (timing === undefined || timing.roundSentAt === null) return timing;
  return {
    ...timing,
    roundSentAt: null,
    agentMs: timing.agentMs + spanMs(timing.roundSentAt, now),
  };
}

export function withWait(timing: RunTiming | undefined, wait: WaitSpan): RunTiming | undefined {
  if (timing === undefined) return undefined;
  const claimed = timeOf(timing.steps[0]?.at ?? '');
  const from = Number.isNaN(claimed) ? wait.from : Math.max(wait.from, claimed);
  if (!(wait.to > from)) return timing;
  const known = timing.waits ?? [];
  const waits = withSpan(known, { from, to: wait.to });
  const added = spansLength(waits) - spansLength(known);
  return { ...timing, heavyWaitMs: timing.heavyWaitMs + added, waits };
}

export function withGates(
  timing: RunTiming | undefined,
  ms: number,
  refused: string | undefined,
): RunTiming | undefined {
  return timing === undefined
    ? undefined
    : {
        ...timing,
        gatesMs: timing.gatesMs + atLeastZero(ms),
        refusedGate: refused ?? timing.refusedGate,
      };
}

export function withOrder(
  timing: RunTiming | undefined,
  stageSince: string | null,
  round: number | null,
): RunTiming | undefined {
  return timing === undefined ? undefined : { ...timing, stageSince, round };
}

export function agentMsOf(timing: RunTiming | undefined, now: number): number | undefined {
  if (timing === undefined) return undefined;
  return timing.agentMs + (timing.roundSentAt === null ? 0 : spanMs(timing.roundSentAt, now));
}

export function stepSpansOf(steps: readonly StepMark[], now: number): readonly StepSpan[] {
  return steps.map((mark, at) => {
    const next = steps[at + 1];
    const end = next === undefined ? now : timeOf(next.at);
    return { step: mark.step, seconds: secondsOf(end - timeOf(mark.at)) };
  });
}
