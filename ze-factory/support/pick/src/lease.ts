export const LEASE_CAP_FACTOR = 2;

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
