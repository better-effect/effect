import { staysParked } from './parking.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AUTHOR_STATES,
  OWN_HINT,
  REVIEW_STATES,
  chooseWhole,
  isModelDecision,
} from '@better-effect/tools-pick';
import type { Details, Pick } from '@better-effect/tools-pick';
import { STAGE_PREFIX, WAIT_LABEL } from '@better-effect/tools-pick/model';
import {
  eligibilityView,
  hasNoChecks,
  snapshotBoard,
  snapshotDetails,
} from './candidate-snapshot.ts';
import { markersOf, refIsIn, repairDependencyGap } from './claim-io.ts';
import { DEFAULT_LIMITS, conflictCheck, escalationCheck } from './escalation.ts';
import type { EscalateCheck, EscalationLimits } from './escalation.ts';
import type { ClaimPorts } from './claim-io.ts';
import type {
  ItemSnapshot,
  Independence,
  Skip,
  VendorPolicy,
  WorkState,
} from '@better-effect/zf-model';
import { mayWork } from '@better-effect/zf-eligibility';
import type { SlotWorker } from '@better-effect/zf-eligibility';
import {
  holderOf,
  itemMarkersOf,
  liveUntilOf,
  newestOf,
  sortRef,
} from '@better-effect/zf-process-rules';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';

export const NOT_FRESH = 'not pickable on fresh data';
export const HANDOFF_WAIT_MS = 60_000;
export const RELEASED_REF_WAIT_MS = 60_000;
export const POLISH_LABEL = 'kind:process-polish';
export const DECISION_LABEL = 'kind:decision';
export const NO_CHECKS_WHY = 'checks pending: the head has no check yet';

export interface Deferral {
  readonly until: number;
  readonly why: 'handoff' | 'young-issue' | 'released-ref' | 'orphan-ref';
  readonly claimId: number | undefined;
}

export type LineCheck =
  | {
      readonly kind: 'pass';
      readonly independence: Independence | null;
      readonly ref: 'none' | 'expired' | 'released';
      readonly claimId: number | undefined;
      readonly expired: ClaimMarker | undefined;
    }
  | ({ readonly kind: 'skip'; readonly scope?: 'worker' } & Skip)
  | { readonly kind: 'defer'; readonly deferral: Deferral }
  | { readonly kind: 'unknown'; readonly why: string; readonly scope?: 'worker' }
  | { readonly kind: 'own-live'; readonly other: ClaimMarker }
  | { readonly kind: 'continue-paused'; readonly old: ClaimMarker }
  | EscalateCheck;

export interface CheckInput {
  readonly line: Pick;
  readonly snapshot: ItemSnapshot;
  readonly worker: SlotWorker;
  readonly slotRunID: string | undefined;
  readonly policy: VendorPolicy;
  readonly deferral: Deferral | undefined;
  readonly blocking: number;
  readonly now: number;
  readonly leaseMs: number;
  readonly repository: string;
  readonly escalation?: EscalationLimits;
  readonly orphanWaitMs?: number;
  readonly isGraceOver?: Details['checksDone'];
}

type Early = LineCheck | undefined;

function stageCheck(input: CheckInput): Early {
  const { issue } = input.snapshot;
  const stages = issue.labels.filter((label) => label.startsWith(STAGE_PREFIX));
  const wanted = `${STAGE_PREFIX}${input.line.state}`;
  if (issue.state === 'open' && stages.length > 1) return conflictCheck(stages);
  return issue.state === 'open' && stages[0] === wanted
    ? undefined
    : { kind: 'skip', code: 'stage-moved', why: 'stage moved' };
}

function kindCheck(input: CheckInput): Early {
  const { labels } = input.snapshot.issue;
  if (labels.includes(POLISH_LABEL)) {
    return { kind: 'skip', code: 'process-polish', why: 'process-polish issue' };
  }
  if (labels.includes('wait:batch'))
    return { kind: 'skip', code: 'not-pickable', why: 'Waiting for batch' };
  return labels.includes(WAIT_LABEL)
    ? { kind: 'skip', code: 'wait-owner', why: 'waits for the owner' }
    : undefined;
}

function receiptOf(markers: readonly ParsedMarker[], claim: ClaimMarker): ParsedMarker | undefined {
  const run = claim.run;
  if (run === undefined) return undefined;
  return markers.find(
    (marker) => (marker.kind === 'trace' || marker.kind === 'released') && marker.run === run,
  );
}

function ownRules(input: CheckInput, markers: readonly ParsedMarker[]): Early {
  const newest = newestOf(markers);
  if (newest?.kind !== 'claim' || newest.worker !== input.worker.agentId) return undefined;
  if (newest.run !== undefined && newest.run === input.slotRunID) return undefined;
  const receipt = receiptOf(markers, newest);
  if (receipt?.kind === 'trace' && receipt.outcome === 'paused') {
    return { kind: 'continue-paused', old: newest };
  }
  return receipt === undefined ? liveCheck(input, newest) : undefined;
}

function liveCheck(input: CheckInput, claim: ClaimMarker): Early {
  return liveUntilOf(claim, input.leaseMs) > input.now
    ? { kind: 'own-live', other: claim }
    : undefined;
}

function holderCheck(input: CheckInput, markers: readonly ParsedMarker[]): Early {
  const holder = holderOf(markers, input.now, input.leaseMs);
  if (holder !== undefined && holder.worker !== input.worker.agentId) {
    return {
      kind: 'skip',
      code: 'live-claim',
      why: `live claim of ${holder.worker} in ${holder.stage}`,
    };
  }
  const own = holder !== undefined || input.line.hint === OWN_HINT;
  return own ? ownRules(input, markers) : undefined;
}

function raceCheck(input: CheckInput, markers: readonly ParsedMarker[]): Early {
  if (input.deferral !== undefined) {
    return input.deferral.until > input.now
      ? { kind: 'defer', deferral: input.deferral }
      : undefined;
  }
  const newest = newestOf(markers);
  const handoff =
    newest?.kind === 'released' && newest.reason === 'handoff' && newest.stage === input.line.state;
  const young =
    input.now - Date.parse(input.snapshot.issue.createdAt) < HANDOFF_WAIT_MS &&
    !markers.some((marker) => marker.kind === 'claim');
  if (!handoff && !young) return undefined;
  const why = handoff ? 'handoff' : 'young-issue';
  return {
    kind: 'defer',
    deferral: { until: input.now + HANDOFF_WAIT_MS, why, claimId: undefined },
  };
}

function blockerCheck(input: CheckInput, markers: readonly ParsedMarker[]): Early {
  const open = input.snapshot.blockers.filter(
    (blocker) => blocker.open && !isModelDecision(blocker),
  );
  const state = input.line.state;
  if (REVIEW_STATES.includes(state) && open.length > 0) {
    return { kind: 'skip', code: 'blocker', why: 'open blocker in a review state' };
  }
  if (!AUTHOR_STATES.includes(state)) return undefined;
  if (open.some((blocker) => !blocker.labels.includes(DECISION_LABEL))) {
    return { kind: 'skip', code: 'blocker', why: 'open blocker that is no decision' };
  }
  const newest = newestOf(markers);
  const parked = newest?.kind === 'released' && newest.reason === 'blocked';
  return parked && open.length > 0
    ? { kind: 'skip', code: 'blocked-decision', why: 'blocked on an open decision' }
    : undefined;
}

export function workStateOf(name: string): WorkState | undefined {
  return WORK_STATE_NAMES.find((known) => known === name);
}

function refWaitOf(
  input: CheckInput,
  wait: {
    readonly why: 'released-ref' | 'orphan-ref';
    readonly ms: number;
    readonly claimId: number | undefined;
  },
): LineCheck {
  const { deferral } = input;
  if (deferral?.why !== wait.why) {
    return {
      kind: 'defer',
      deferral: { until: input.now + wait.ms, why: wait.why, claimId: wait.claimId },
    };
  }
  return deferral.until > input.now ? { kind: 'defer', deferral } : refGone(deferral.claimId);
}

function refGone(seen: number | undefined): LineCheck {
  return { kind: 'pass', independence: null, ref: 'released', claimId: seen, expired: undefined };
}

type RefSort = ReturnType<typeof sortRef>;

function standingRef(
  input: CheckInput,
  found: { readonly ref: string; readonly sort: RefSort; readonly newest: ClaimMarker | undefined },
): LineCheck {
  const { sort, newest } = found;
  const orphanMs = input.orphanWaitMs;
  if (sort === 'ambiguous' && newest === undefined && orphanMs !== undefined) {
    return refWaitOf(input, { why: 'orphan-ref', ms: orphanMs, claimId: undefined });
  }
  if (sort !== 'released') {
    return { kind: 'skip', code: 'claim-ref', why: `claim ref ${found.ref} is ${sort}` };
  }
  return refWaitOf(input, { why: 'released-ref', ms: RELEASED_REF_WAIT_MS, claimId: newest?.id });
}

function refCheck(
  input: CheckInput,
  state: WorkState,
  markers: readonly ParsedMarker[],
  independence: Independence | null,
): LineCheck {
  const ref = `claim/${state}-${String(input.line.number)}`;
  const sort = sortRef(state, markers, input.now, input.leaseMs);
  const newest = markers
    .filter((marker): marker is ClaimMarker => marker.kind === 'claim' && marker.stage === state)
    .at(-1);
  const passed = (kind: 'none' | 'expired', claim: ClaimMarker | undefined): LineCheck => ({
    kind: 'pass',
    independence,
    ref: kind,
    claimId: claim?.id,
    expired: claim,
  });
  if (sort === 'expired') return passed('expired', newest);
  if (!refIsIn(input.snapshot.claimRefs, ref)) return passed('none', undefined);
  const waited = standingRef(input, { ref, sort, newest });
  return waited.kind === 'pass' ? { ...waited, independence } : waited;
}

type Fresh =
  | { readonly kind: 'go'; readonly independence: Independence | null }
  | ({ readonly kind: 'skip'; readonly scope: 'worker' } & Skip)
  | { readonly kind: 'unknown'; readonly why: string; readonly scope: 'worker' };

const NO_CHECKS_SKIP: Fresh = Object.freeze({
  kind: 'skip',
  scope: 'worker',
  code: 'not-pickable',
  why: NO_CHECKS_WHY,
});

function waitsForChecks(input: CheckInput, state: WorkState, details: Details): Op<boolean> {
  return op('candidate-waits-for-checks')(async (ctx) => {
    const { pull } = input.snapshot;
    const needed = state === 'code-review' || state === 'merge';
    if (!needed || pull === undefined || !hasNoChecks(input.snapshot)) return false;
    return !(await ctx.use(details.checksDone(pull.headSha)));
  });
}

function freshCheck(input: CheckInput, state: WorkState): Op<Fresh> {
  return op('candidate-fresh-check')(async (ctx) => {
    const board = snapshotBoard(input.snapshot, input.blocking, {
      now: input.now,
      repository: input.repository,
    });
    const { model, vendor } = input.worker;
    const sameVendorAllowed = input.policy.unknownAuthorsAllowed === true;
    const worker = {
      id: input.worker.agentId,
      model,
      vendor,
      states: [state],
      sameVendorAllowed,
      sameVendorReviewer: input.policy.sameVendorReviewers.includes(vendor),
      leaseMs: input.leaseMs,
      vendorRules: input.policy.vendors ?? [],
      ...(input.policy.topModels === undefined ? {} : { topModels: input.policy.topModels }),
    };
    const details = snapshotDetails(input.snapshot, input.isGraceOver);
    const picks = await ctx.use(chooseWhole(board, worker, details, 1));
    const waits = picks.length === 0 && (await ctx.use(waitsForChecks(input, state, details)));
    if (waits) return NO_CHECKS_SKIP;
    if (picks.length === 0) {
      return {
        kind: 'skip',
        scope: 'worker',
        code: 'not-pickable',
        why: NOT_FRESH,
      };
    }
    const may = mayWork(eligibilityView(input.snapshot), input.worker, state, input.policy);
    if (may.kind === 'yes') return { kind: 'go', independence: may.independence };
    if (may.kind === 'no') return { kind: 'skip', scope: 'worker', code: may.code, why: may.why };
    return { kind: 'unknown', scope: 'worker', why: may.why };
  });
}

function earlyOf(input: CheckInput, markers: readonly ParsedMarker[], state: WorkState): Early {
  return (
    kindCheck(input) ??
    stageCheck(input) ??
    holderCheck(input, markers) ??
    raceCheck(input, markers) ??
    blockerCheck(input, markers) ??
    escalationCheck({
      markers,
      items: itemMarkersOf(input.snapshot),
      state,
      now: input.now,
      limits: input.escalation ?? DEFAULT_LIMITS,
    })
  );
}

export function checkLine(ports: ClaimPorts, input: CheckInput): Op<LineCheck> {
  return op('candidate-check-line')(async (ctx) => {
    const markers = markersOf(input.snapshot.issueComments);
    const state = workStateOf(input.line.state);
    if (state === undefined) return { kind: 'skip', code: 'unknown', why: 'unknown state' };
    const early = earlyOf(input, markers, state);
    if (early !== undefined) return early;
    if (await ctx.use(staysParked(ports.tracker, input.snapshot.issue)))
      return { kind: 'skip', code: 'not-pickable', why: 'Parked P3' };
    const repaired = await ctx.use(
      repairDependencyGap(
        ports,
        input.line.number,
        input.snapshot.issue.body,
        input.snapshot.blockers,
      ),
    );
    if (repaired === 'added') {
      return { kind: 'skip', code: 'blocker', why: 'dependency added from the Depends on line' };
    }
    if (repaired === 'unknown') return { kind: 'unknown', why: 'dependency repair failed' };
    const fresh = await ctx.use(freshCheck(input, state));
    if (fresh.kind !== 'go') return fresh;
    return refCheck(input, state, markers, fresh.independence);
  });
}
