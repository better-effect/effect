import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readSnapshot } from './candidate-snapshot.ts';
import { continuePaused } from './claim.ts';
import { markersOf } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type {
  RunRecord,
  SlotRecord,
  VendorPolicy,
  WorkState,
} from '@better-effect/zf-model/internal/model.ts';
import { pausedAnswer } from './paused-eligibility.ts';
import type { Claimed } from './claim-types.ts';

export function refusal(slot: string, why: string): StateError {
  return new StateError({
    message: `cannot continue ${slot}: ${why}`,
    file: slot,
    problems: [why],
  });
}

export interface ContinueInput {
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly state: WorkState;
  readonly policy: VendorPolicy;
}

export function continueRun(ports: ClaimPorts, input: ContinueInput): Op<Claimed, StateError> {
  return op<{ errors: StateError }>('continue-run')(async (ctx): Promise<Claimed> => {
    const { record, run, state } = input;
    const slot = record.slot;
    const read = await ctx.use(
      readSnapshot(ports, { issue: run.issue, pull: run.pull ?? undefined }),
    );
    if (read.kind !== 'ok') return ctx.fail(refusal(slot, 'the item cannot be read'));
    const old = markersOf(read.snapshot.issueComments).find(
      (marker) => marker.kind === 'claim' && marker.run === run.runId,
    );
    if (old?.kind !== 'claim') return ctx.fail(refusal(slot, 'own claim not found'));
    const worker = { agentId: record.agentId, model: record.model, vendor: record.vendor };
    const answer = pausedAnswer(read.snapshot, worker, state, input.policy);
    if (answer.kind === 'refused') return ctx.fail(refusal(slot, `not eligible: ${answer.why}`));
    const claim = await ctx.use(
      continuePaused(ports, {
        slot,
        worker,
        issue: run.issue,
        state,
        pull: run.pull ?? undefined,
        mode: 'takeover',
        seenClaimId: old.id,
        independence: answer.independence,
        snapshot: read.snapshot,
        old,
      }),
    );
    return claim.kind === 'claimed' ? claim.claimed : ctx.fail(refusal(slot, claim.kind));
  });
}
