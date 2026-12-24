import { BEAT_EVERY_MS, BEAT_RETRY_MS } from '@better-effect/zf-model';
import type { EffectKind, RunRecord } from '@better-effect/zf-model';
import type { OwnerProof, OwnerStanding, TrackerPort } from '@better-effect/zf-ports';

export const PROOF_AGE_MS = BEAT_EVERY_MS + BEAT_RETRY_MS;
export const LEASE_MARGIN_MS = 2 * BEAT_EVERY_MS;

const FRESH_KINDS: readonly EffectKind[] = Object.freeze([
  'push',
  'swap-state-label',
  'close-issue',
  'queue-pr',
  'enqueue-pr',
  'update-branch',
  'verdict-status',
  'review',
  'mark-pr-ready',
  'convert-pr-to-draft',
  'dismiss-review',
]);

export interface ProofDeps {
  readonly tracker: Pick<TrackerPort, 'budget'>;
  readonly clock: { readonly now: () => number };
  readonly proof?: (() => OwnerProof | undefined) | undefined;
  readonly standing?: (() => OwnerStanding | undefined) | undefined;
}

export function needsFreshOwner(kind: EffectKind | undefined): boolean {
  return kind !== undefined && FRESH_KINDS.includes(kind);
}

function newerOf(a: OwnerProof | undefined, b: OwnerProof | undefined): OwnerProof | undefined {
  if (a === undefined || b === undefined) return a ?? b;
  return a.at >= b.at ? a : b;
}

function mayProve(d: ProofDeps, run: Pick<RunRecord, 'finish'>): boolean {
  if (run.finish.released || (d.tracker.budget?.()?.remaining ?? 1) <= 0) return false;
  return d.standing?.() === 'sound';
}

export function ownerProven(
  d: ProofDeps,
  run: Pick<RunRecord, 'finish'>,
  last?: OwnerProof,
): boolean {
  const proof = mayProve(d, run) ? newerOf(d.proof?.(), last) : undefined;
  if (proof === undefined) return false;
  const now = d.clock.now();
  const age = now - proof.at;
  return age >= 0 && age <= PROOF_AGE_MS && proof.leaseEnd - now >= LEASE_MARGIN_MS;
}
