import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { slotParked } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, StateError } from '@better-effect/zf-model';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { holdsOf, slotOf } from '@better-effect/zf-state';
import { forgetLaunch, rememberLaunch } from './launch-key.ts';
import type { LaunchDeps } from './launch-kit.ts';
import { startOutcomeOf } from './launch-start-outcome.ts';
import { occupantOf } from './session-occupant.ts';
import { WHY_MAX } from './session-kit.ts';
import { startSession } from './session-start.ts';
import type { SendOutcome } from './launch-types.ts';
import type { StartResult } from './session-types.ts';

export type WarmResult = 'started' | 'skipped' | 'failed';

export interface WarmInput {
  readonly slot: string;
  readonly coreId: string | undefined;
  readonly place: HarnessPlace;
}

export const WARM_OUTCOMES_MAX = 64;

interface Eligible {
  readonly record: SlotRecord;
  readonly run: RunRecord;
}

function workerRun(record: SlotRecord | undefined): RunRecord | undefined {
  const run = record?.run ?? null;
  if (record === undefined || run === null || record.terminal === null) return undefined;
  return record.role === 'worker' && run.promptAttempts === 0 ? run : undefined;
}

function eligibleOf(deps: LaunchDeps, slot: string): Eligible | undefined {
  const record = slotOf(deps.book.get(), slot);
  const run = workerRun(record);
  if (record === undefined || run === undefined) return undefined;
  if (record.session.state === 'needs-person') return undefined;
  if (slotParked(holdsOf(deps.book.get()), slot)) return undefined;
  return deps.harnessOf(record.harness) === undefined ? undefined : { record, run };
}

function storeOutcome(deps: LaunchDeps, runID: string, outcome: SendOutcome): void {
  const { warmOutcomes } = deps.memory;
  while (warmOutcomes.size >= WARM_OUTCOMES_MAX) {
    const oldest = warmOutcomes.keys().next();
    if (oldest.done === true) break;
    warmOutcomes.delete(oldest.value);
  }
  warmOutcomes.set(runID, outcome);
}

function notReady(
  deps: LaunchDeps,
  at: Eligible,
  started: Exclude<StartResult, { readonly start: 'ready' }>,
): Op<WarmResult, StateError> {
  return op<{ errors: StateError }>('warm-not-ready')(async (ctx): Promise<WarmResult> => {
    const { record, run } = at;
    const verdict = await ctx.use(startOutcomeOf(deps, { slot: record.slot, run }, started));
    if (verdict !== undefined && verdict.kind !== 'soft') {
      storeOutcome(deps, run.runId, verdict);
    }
    deps.log.event({
      slot: record.slot,
      event: 'session-warm-failed',
      detail: { harness: record.harness, why: started.why.slice(0, WHY_MAX) },
    });
    return 'failed';
  });
}

export function warmStart(deps: LaunchDeps, input: WarmInput): Op<WarmResult, StateError> {
  return op<{ errors: StateError }>('warm-start')(async (ctx): Promise<WarmResult> => {
    const { slot } = input;
    const at = eligibleOf(deps, slot);
    if (at === undefined) return 'skipped';
    const seen = await ctx.use(occupantOf(deps, slot));
    if (!seen.ok || seen.agent !== undefined) return 'skipped';
    const { record } = at;
    forgetLaunch(deps, slot);
    const started = await ctx.use(
      startSession(deps, {
        slot,
        harness: record.harness,
        model: record.model,
        coreId: input.coreId,
        place: input.place,
      }),
    );
    if (started.start !== 'ready') return ctx.use(notReady(deps, at, started));
    rememberLaunch(deps, {
      slot,
      harness: record.harness,
      model: record.model,
      role: record.role,
      place: input.place,
    });
    deps.log.event({ slot, event: 'session-warm-ready', detail: { harness: record.harness } });
    return 'started';
  });
}
