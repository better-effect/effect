import { notImplemented } from '@better-effect/kernel';

export const LEASE_CAP_FACTOR = 2;

export const releaseMatchesClaim: (
  claim: { readonly run?: string | undefined; readonly worker: string | undefined },
  released: { readonly run?: string | undefined; readonly worker: string | undefined },
) => boolean = notImplemented;

export function leaseEndOf(claim: {
  readonly leaseUntil: string;
  readonly editedAt: string;
  readonly leaseMs: number;
}): number {
  return Math.min(
    Date.parse(claim.leaseUntil),
    Date.parse(claim.editedAt) + LEASE_CAP_FACTOR * claim.leaseMs,
  );
}
