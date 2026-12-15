import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure } from '@better-effect/tools-pick';
import type { WorkerReportError } from '../errors.ts';
import type { Claim } from '../model.ts';

export const CLAIM_REF = Object.freeze(/^refs\/heads\/claim\/(?<stage>[a-z-]+)-(?<issue>\d+)$/u);
export const CLAIM_MARKER = Object.freeze(
  /^CLAIM stage=(?<stage>\S+) worker=(?<worker>\S+) .*?lease-until=(?<lease>\S+)/u,
);
export const HEAD_BRANCH = Object.freeze(/^issue-(?<issue>\d+)$/u);

export type GhRead = (args: readonly string[]) => Op<string, GhFailure>;

export function claimOf(
  issue: number,
  stage: string,
  bodies: readonly string[],
): Claim | undefined {
  const groups = bodies
    .map((body) => CLAIM_MARKER.exec(body)?.groups)
    .findLast((found) => found?.['stage'] === stage);
  if (groups === undefined) return undefined;
  const lease = Date.parse(groups['lease'] ?? '');
  return {
    issue,
    stage,
    worker: groups['worker'] ?? '',
    leaseUntil: Number.isNaN(lease) ? 0 : lease,
  };
}

export const claims: (
  repository: string,
  read?: GhRead,
) => Op<readonly Claim[], WorkerReportError> = notImplemented;

export const pullsByIssue: (repository: string, read?: GhRead) => Op<ReadonlyMap<number, number>> =
  notImplemented;
