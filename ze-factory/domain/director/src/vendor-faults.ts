import { AGENT_ERROR, vendorScopeOf } from '@better-effect/zf-model';
import type { DirectorState, HoldScope } from '@better-effect/zf-model';
import type { WatchOutcome } from './watch-slot.ts';
import type { WatchMemory } from './watch.ts';

const TURN_OVER: readonly string[] = Object.freeze(['idle', 'done']);
export const PROBE_ENDED = 'the probe run ended as ';

export function oneSessionEvidence(evidence: string): boolean {
  return evidence === AGENT_ERROR || evidence.startsWith(PROBE_ENDED);
}

export type WaitKind = 'none' | 'provider' | 'session';

export function waitKindOf(watch: WatchMemory | undefined): WaitKind {
  if (watch?.providerSince === undefined) return 'none';
  return watch.providerSaid === AGENT_ERROR ? 'session' : 'provider';
}

export function goodTurn(before: WatchMemory | undefined, outcome: WatchOutcome): boolean {
  if (outcome.kind !== 'turn-ended' || before?.status !== 'working') return false;
  const { status } = outcome.memory;
  return status !== undefined && TURN_OVER.includes(status);
}

export interface VendorFacts {
  readonly state: DirectorState;
  readonly watch: ReadonlyMap<string, WatchMemory>;
  readonly scope: HoldScope;
}

export function providerWaiting(facts: VendorFacts): boolean {
  return facts.state.slots.some(
    (slot) =>
      slot.run !== null &&
      vendorScopeOf(slot.vendor) === facts.scope &&
      waitKindOf(facts.watch.get(slot.run.runId)) === 'provider',
  );
}

export interface ErrorWindow {
  readonly now: number;
  readonly windowMs: number;
  readonly goodAt: number | undefined;
}

export function erroredSlots(facts: VendorFacts, window: ErrorWindow): readonly string[] {
  const { now, windowMs, goodAt } = window;
  return facts.state.slots
    .filter((slot) => {
      if (slot.run === null || vendorScopeOf(slot.vendor) !== facts.scope) return false;
      const watch = facts.watch.get(slot.run.runId);
      const since = watch?.providerSince;
      if (since === undefined || waitKindOf(watch) !== 'session') return false;
      return now - since < windowMs && (goodAt === undefined || since > goodAt);
    })
    .map((slot) => slot.slot);
}
