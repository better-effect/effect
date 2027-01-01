export const LEASE_CAP_FACTOR = 2;

function runIdOf(run: string | undefined): string | undefined {
  return run === 'none' ? undefined : run;
}

export function releaseMatchesClaim(
  claim: { readonly run?: string | undefined; readonly worker: string | undefined },
  released: { readonly run?: string | undefined; readonly worker: string | undefined },
): boolean {
  const claimRun = runIdOf(claim.run);
  const releasedRun = runIdOf(released.run);
  if (claimRun !== undefined || releasedRun !== undefined) return claimRun === releasedRun;
  const claimWorker = claim.worker;
  return claimWorker !== undefined && claimWorker === released.worker;
}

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
