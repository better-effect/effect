import { settleSync } from '@better-effect/kernel';
import type { Claim } from './model.ts';

export const CLAIM_REF = Object.freeze(/^refs\/heads\/claim\/(?<stage>[a-z-]+)-(?<issue>\d+)$/u);
export const CLAIM_MARKER = Object.freeze(
  /^CLAIM stage=(?<stage>\S+) worker=(?<worker>\S+) .*?lease-until=(?<lease>\S+)/u,
);
export const HEAD_BRANCH = Object.freeze(/^issue-(?<issue>\d+)$/u);

export function lines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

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

export function bodiesOf(text: string): readonly string[] {
  return lines(text).flatMap((line) => {
    const parsed = settleSync((): unknown => JSON.parse(line));
    return parsed.kind === 'ok' && typeof parsed.value === 'string' ? [parsed.value] : [];
  });
}
