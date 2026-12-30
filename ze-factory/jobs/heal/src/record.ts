import { DAY_MS, LEASE_MS, firstLineOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import {
  ANSWER_START,
  holderOf,
  itemMarkersOf,
  liveUntilOf,
  markerKeyOfLine,
  parseMarker,
} from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import { WINDOW_MS, runsOf } from './runs.ts';
import type { CountedRun } from './runs.ts';

export interface LiveClaim {
  readonly run: string;
  readonly head: string;
  readonly since: string;
  readonly until: number;
  readonly seenAt: number;
}

export interface IssueRecord {
  readonly number: number;
  readonly updatedAt: string;
  readonly runs: readonly CountedRun[];
  readonly releases: readonly string[];
  readonly claim: LiveClaim | null;
  readonly claimStages: readonly string[];
  readonly newestAt: string;
  readonly markers: readonly string[];
  readonly askedAt: string;
  readonly loops: readonly string[];
}

export interface IssueRead {
  readonly number: number;
  readonly updatedAt: string | undefined;
  readonly comments: readonly TrackerComment[];
  readonly before: IssueRecord | undefined;
  readonly now: number;
}

const EXPIRY_MS = 7 * DAY_MS;
const ESCALATION = 'NEEDS-HUMAN escalation';
const LOOP = 'Loop: ';
const ASKS: readonly string[] = Object.freeze(['question', 'needs-a-person']);

function claimOfRead(
  markers: readonly ParsedMarker[],
  { before, now }: IssueRead,
): LiveClaim | null {
  const holder = holderOf(markers, now, LEASE_MS);
  if (holder === undefined) return null;
  const run = holder.run ?? holder.worker;
  const head = holder.head ?? 'none';
  const same = before?.claim?.run === run && before.claim.head === head;
  return {
    run,
    head,
    since: holder.createdAt,
    until: liveUntilOf(holder, LEASE_MS),
    seenAt: same ? before.claim.seenAt : now,
  };
}

function askedAtOf(comments: readonly TrackerComment[]): string {
  let asked = '';
  for (const comment of comments) {
    if (!comment.trusted) continue;
    const line = firstLineOf(comment.body);
    if (ANSWER_START.test(line)) asked = '';
    else if (ASKS.includes(markerKeyOfLine(line) ?? '')) {
      asked = line.startsWith(ESCALATION) ? comment.createdAt : '';
    }
  }
  return asked;
}

export function recordOf(read: IssueRead): IssueRecord {
  const { number, updatedAt, comments, now } = read;
  const markers = comments.flatMap((comment) => parseMarker(comment) ?? []);
  const trusted = comments.filter((comment) => comment.trusted);
  return {
    number,
    updatedAt: updatedAt ?? '',
    runs: runsOf(comments, now - WINDOW_MS),
    releases: markers.flatMap((marker) =>
      marker.kind === 'released' &&
      marker.reason === 'lease-expired' &&
      Date.parse(marker.createdAt) >= now - EXPIRY_MS
        ? [marker.createdAt]
        : [],
    ),
    claim: claimOfRead(markers, read),
    claimStages: markers.flatMap((marker) => (marker.kind === 'claim' ? [marker.stage] : [])),
    newestAt:
      trusted
        .map((comment) => comment.createdAt)
        .toSorted()
        .at(-1) ?? '',
    markers: itemMarkersOf({ issueComments: comments, pullComments: [] }).map(({ key }) => key),
    askedAt: askedAtOf(comments),
    loops: trusted.map((comment) => firstLineOf(comment.body)).filter((l) => l.startsWith(LOOP)),
  };
}
