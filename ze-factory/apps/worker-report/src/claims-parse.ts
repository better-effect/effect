import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { ClaimMarker } from './cost-model.ts';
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

export const MARKER_PAGE_SIZE = 100;
export const MARKER_PAGES_AT_ONCE = 20;
export const MARKER_QUERY =
  '(length | "#\\(.)"), (.[] | select(.body | test("^(CLAIM|RELEASED) ")) | {issue: (.issue_url | split("/") | last | tonumber), created: .created_at, updated: .updated_at, body: (.body | split("\\n")[0])} | @json)';
export const COUNT_MARK = Object.freeze(/^#(?<count>\d+)$/u);

function markerOf(line: string): readonly ClaimMarker[] {
  const parsed = settleSync((): unknown => JSON.parse(line));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const { issue, created, updated, body } = parsed.value;
  if (typeof issue !== 'number' || typeof body !== 'string') return [];
  const createdAt = typeof created === 'string' ? Date.parse(created) : Number.NaN;
  const updatedAt = typeof updated === 'string' ? Date.parse(updated) : Number.NaN;
  if (Number.isNaN(createdAt)) return [];
  return [
    { issue, createdAt, updatedAt: Number.isNaN(updatedAt) ? createdAt : updatedAt, line: body },
  ];
}

export function markersOf(text: string): readonly ClaimMarker[] {
  return lines(text).flatMap((line) => markerOf(line));
}

export interface MarkerPage {
  readonly markers: readonly ClaimMarker[];
  readonly last: boolean;
}

export function markerPageOf(text: string): MarkerPage {
  const count = COUNT_MARK.exec(lines(text)[0] ?? '')?.groups?.['count'];
  return {
    markers: markersOf(text),
    last: count === undefined || Number(count) < MARKER_PAGE_SIZE,
  };
}

export const markerPath = (repository: string, since: number, page: number): string =>
  `repos/${repository}/issues/comments?since=${new Date(since).toISOString()}&per_page=${String(MARKER_PAGE_SIZE)}&page=${String(page)}`;
