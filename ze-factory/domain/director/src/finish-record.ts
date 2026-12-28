import { traceClassOf } from '@better-effect/zf-model';
import type { RunOutcome } from '@better-effect/zf-model';
import { runRecordLines } from '@better-effect/zf-process-rules';
import type { RunRecordLines } from '@better-effect/zf-process-rules';
import type { Held } from './finish-common.ts';
import type { Ending } from './finish-types.ts';

export function runOutcomeOf(outcome: Ending['outcome']): RunOutcome {
  return outcome === 'needs-input' ? 'failed' : outcome;
}

export function traceRecordOf(held: Held, ending: Ending, now: number): RunRecordLines {
  return runRecordLines({
    run: held.run,
    stage: held.run.state,
    harness: held.slot.harness,
    failureClass: traceClassOf(
      runOutcomeOf(ending.outcome),
      ending.cause,
      ending.modelCause ? 'model' : 'runner',
    ),
    now,
  });
}
