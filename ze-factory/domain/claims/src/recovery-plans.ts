import { LEASE_MS } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import { newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';
import type { RecoverFacts, RecoverPlan } from './recover.ts';

export const REF_KEPT_WHY = 'the own claim ref is not deleted yet';
const OVERTAKEN_WHY = 'a newer marker ended the own claim';
const CONTINUING: readonly string[] = Object.freeze(['free', 'claimed', 'ordered']);

function ownClaim(markers: readonly ParsedMarker[], runId: string): ClaimMarker | undefined {
  return markers.find(
    (marker): marker is ClaimMarker => marker.kind === 'claim' && marker.run === runId,
  );
}

function unreadPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  const lapsed = facts.now - Date.parse(run.phaseAt) >= (facts.leaseMs ?? LEASE_MS);
  if (!lapsed) return { action: { kind: 'wait', slot: slot.slot, why: 'markers unread' } };
  return facts.refCreated && facts.isOutage === true
    ? { action: { kind: 'wait', slot: slot.slot, why: REF_KEPT_WHY }, keepRef: true }
    : { action: { kind: 'drop', slot: slot.slot, why: 'markers unread past the lease' } };
}

export function pendingPlan(slot: SlotRecord, run: RunRecord, facts: RecoverFacts): RecoverPlan {
  if (facts.readFailed) return unreadPlan(slot, run, facts);
  const own = ownClaim(facts.markers, run.runId);
  if (own !== undefined) {
    return isOwned(facts.markers, run.runId)
      ? { action: { kind: 'continue', slot: slot.slot, phase: 'claimed' }, foundId: own.id }
      : { action: { kind: 'drop', slot: slot.slot, why: OVERTAKEN_WHY } };
  }
  const started = Date.parse(run.phaseAt);
  const newer = facts.markers.some(
    (marker) =>
      marker.kind === 'claim' &&
      marker.stage === run.state &&
      Date.parse(marker.createdAt) >= started,
  );
  if (facts.refCreated && !newer) {
    return {
      action: { kind: 'drop', slot: slot.slot, why: 'ref created, no marker: own ref deleted' },
      deleteRef: true,
    };
  }
  return { action: { kind: 'drop', slot: slot.slot, why: 'claim never posted' } };
}

function sessionAlive(slot: SlotRecord, facts: RecoverFacts): boolean {
  if (facts.resultExists) return true;
  if (facts.agent === undefined) return false;
  if (slot.terminal !== null && facts.agent.address !== slot.terminal.address) return false;
  if (facts.agent.status === 'working') return true;
  return slot.session.state === 'used' && slot.session.startedIn === facts.coreId;
}

export function ownPlan(slot: SlotRecord, facts: RecoverFacts): RecoverPlan {
  if (CONTINUING.includes(slot.phase)) {
    const phase = slot.phase === 'ordered' ? 'ordered' : 'claimed';
    return { action: { kind: 'continue', slot: slot.slot, phase }, lateBeat: true };
  }
  if (sessionAlive(slot, facts)) {
    const phase = slot.phase === 'launched' ? 'launched' : 'running';
    return { action: { kind: 'continue', slot: slot.slot, phase }, lateBeat: true };
  }
  return {
    action: { kind: 'finish', slot: slot.slot, outcome: 'failed', cause: 'session-lost' },
    record: { outcome: 'failed', cause: 'session-lost' },
  };
}

export function closingOf(
  markers: readonly ParsedMarker[],
  runId: string,
): Extract<ParsedMarker, { readonly kind: 'released' | 'trace' }> | undefined {
  return markers.find(
    (marker): marker is Extract<ParsedMarker, { readonly kind: 'released' | 'trace' }> =>
      (marker.kind === 'released' || marker.kind === 'trace') && marker.run === runId,
  );
}

export function isOwned(markers: readonly ParsedMarker[], runId: string): boolean {
  const newest = newestOf(markers);
  return newest?.kind === 'claim' && newest.run === runId;
}

export function lostPlan(slot: SlotRecord): RecoverPlan {
  return {
    action: {
      kind: 'finish',
      slot: slot.slot,
      outcome: 'ownership-lost',
      cause: 'ownership-lost',
    },
    record: { outcome: 'ownership-lost', cause: 'ownership-lost' },
  };
}
