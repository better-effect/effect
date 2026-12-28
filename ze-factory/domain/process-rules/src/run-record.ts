import {
  agentMsOf,
  isoSecondsOf,
  secondsOf,
  startedAtOf,
  stepSpansOf,
} from '@better-effect/zf-model';
import type { RunRecord, RunTiming, StepSpan, TraceClass } from '@better-effect/zf-model';
import type { TraceRecord } from './trace-record.ts';

const UNKNOWN = 'unknown';
const NO_GATE = 'none';

export interface RunRecordLines {
  readonly record: TraceRecord;
  readonly steps: readonly StepSpan[];
}

export interface RunRecordFacts {
  readonly run: RunRecord;
  readonly stage: string;
  readonly harness: string;
  readonly failureClass: TraceClass;
  readonly now: number;
}

function claimedOf(run: RunRecord): string {
  const first = Date.parse(run.timing?.steps[0]?.at ?? '');
  if (Number.isFinite(first)) return isoSecondsOf(first);
  const started = startedAtOf(run.runId);
  return started === undefined ? UNKNOWN : isoSecondsOf(started);
}

function wallSecondsOf(claimed: string, ended: string): number {
  const ms = Date.parse(ended) - Date.parse(claimed);
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : secondsOf(ms);
}

function timesOf(timing: RunTiming | undefined, now: number, wallS: number) {
  if (timing === undefined) {
    return { round: UNKNOWN, agentS: UNKNOWN, gatesS: UNKNOWN, heavyWaitS: UNKNOWN } as const;
  }
  return {
    round: timing.round ?? 'none',
    agentS: secondsOf(agentMsOf(timing, now) ?? 0),
    gatesS: secondsOf(timing.gatesMs),
    heavyWaitS: Math.min(secondsOf(timing.heavyWaitMs), wallS),
  } as const;
}

export function runRecordLines(facts: RunRecordFacts): RunRecordLines {
  const { run, now } = facts;
  const timing = run.timing;
  const claimed = claimedOf(run);
  const ended = isoSecondsOf(now);
  const record: TraceRecord = {
    issue: run.issue,
    stage: facts.stage,
    harness: facts.harness,
    stageSince: timing?.stageSince ?? UNKNOWN,
    claimed,
    ended,
    failureClass: facts.failureClass,
    gate: timing?.refusedGate ?? NO_GATE,
    ...timesOf(timing, now, wallSecondsOf(claimed, ended)),
  };
  return { record, steps: timing === undefined ? [] : stepSpansOf(timing.steps, now) };
}
