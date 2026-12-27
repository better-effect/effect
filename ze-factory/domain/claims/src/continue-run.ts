import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readSnapshot } from './candidate-snapshot.ts';
import { continuePaused } from './claim.ts';
import { markersOf } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import { StateError } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, VendorPolicy, WorkState } from '@better-effect/zf-model';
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

export type ContinueResult =
  | { readonly kind: 'continued'; readonly claimed: Claimed }
  | {
      readonly kind: 'refused';
      readonly why: string;
      readonly held: 'paused-run' | 'new-claim';
      readonly side: 'director' | 'item';
    };

function refused(
  why: string,
  held: 'paused-run' | 'new-claim',
  side: 'director' | 'item',
): ContinueResult {
  return { kind: 'refused', why, held, side };
}

export function continueOutcome(
  ports: ClaimPorts,
  input: ContinueInput,
): Op<ContinueResult, StateError> {
  return op<{ errors: StateError }>('continue-outcome')(async (ctx): Promise<ContinueResult> => {
    const { record, run, state } = input;
    const slot = record.slot;
    const read = await ctx.use(
      readSnapshot(ports, { issue: run.issue, pull: run.pull ?? undefined }),
    );
    if (read.kind !== 'ok') return refused('the item cannot be read', 'paused-run', 'director');
    const old = markersOf(read.snapshot.issueComments).find(
      (marker) => marker.kind === 'claim' && marker.run === run.runId,
    );
    if (old?.kind !== 'claim') return refused('own claim not found', 'paused-run', 'item');
    const worker = { agentId: record.agentId, model: record.model, vendor: record.vendor };
    const answer = pausedAnswer(read.snapshot, worker, state, input.policy);
    if (answer.kind === 'refused') {
      return refused(`not eligible: ${answer.why}`, 'paused-run', 'item');
    }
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
    if (claim.kind === 'claimed') return { kind: 'continued', claimed: claim.claimed };
    return refused(claim.kind, 'new-claim', claim.kind === 'pending' ? 'director' : 'item');
  });
}

export function continueRun(ports: ClaimPorts, input: ContinueInput): Op<Claimed, StateError> {
  return op<{ errors: StateError }>('continue-run')(async (ctx): Promise<Claimed> => {
    const result = await ctx.use(continueOutcome(ports, input));
    return result.kind === 'continued'
      ? result.claimed
      : ctx.fail(refusal(input.record.slot, result.why));
  });
}
