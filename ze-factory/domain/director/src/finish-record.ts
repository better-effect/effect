import {
  agentMsOf,
  isoSecondsOf,
  secondsOf,
  startedAtOf,
  stepSpansOf,
  traceClassOf,
} from '@better-effect/zf-model';
import type { RunOutcome, RunTiming, StepSpan } from '@better-effect/zf-model';
import type { TraceRecord } from '@better-effect/zf-process-rules';
import type { Held } from './finish-common.ts';
import type { Ending } from './finish-types.ts';

const UNKNOWN = 'unknown';
const NO_GATE = 'none';

export interface RunRecordLines {
  readonly record: TraceRecord;
  readonly steps: readonly StepSpan[];
}

export function runOutcomeOf(outcome: Ending['outcome']): RunOutcome {
  return outcome === 'needs-input' ? 'failed' : outcome;
}

function claimedOf(runID: string): string {
  const started = startedAtOf(runID);
  return started === undefined ? UNKNOWN : isoSecondsOf(started);
}

function timesOf(timing: RunTiming | undefined, now: number) {
  if (timing === undefined) {
    return { round: UNKNOWN, agentS: UNKNOWN, gatesS: UNKNOWN, heavyWaitS: UNKNOWN } as const;
  }
  return {
    round: timing.round ?? 'none',
    agentS: secondsOf(agentMsOf(timing, now) ?? 0),
    gatesS: secondsOf(timing.gatesMs),
    heavyWaitS: secondsOf(timing.heavyWaitMs),
  } as const;
}

export function traceRecordOf(held: Held, ending: Ending, now: number): RunRecordLines {
  const { run, slot } = held;
  const timing = run.timing;
  const record: TraceRecord = {
    issue: run.issue,
    stage: run.state,
    harness: slot.harness,
    stageSince: timing?.stageSince ?? UNKNOWN,
    claimed: claimedOf(run.runId),
    ended: isoSecondsOf(now),
    failureClass: traceClassOf(runOutcomeOf(ending.outcome), ending.cause),
    gate: timing?.refusedGate ?? NO_GATE,
    ...timesOf(timing, now),
  };
  return { record, steps: timing === undefined ? [] : stepSpansOf(timing.steps, now) };
}
