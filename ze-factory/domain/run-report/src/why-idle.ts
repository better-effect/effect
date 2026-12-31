import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { StallRoot, StallRow, UnblockPart } from './activity-types.ts';
import { STARTS, isStop } from './director-life.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';

const MINUTE_MS = 60_000;
const NO_UNBLOCK: UnblockPart = Object.freeze({
  taken: Object.freeze([]),
  left: Object.freeze([]),
  why: undefined,
});

function rootOf(value: unknown): StallRoot | undefined {
  if (!isRecord(value)) return undefined;
  const { issue, code, holds } = value;
  return isNumber(issue) && isString(code) && isNumber(holds) ? { issue, code, holds } : undefined;
}

function rootsOf(event: ReportEvent): readonly StallRoot[] {
  const told = event.detail['roots'];
  return isArray(told) ? told.flatMap((each) => rootOf(each) ?? []) : [];
}

function reasonsOf(event: ReportEvent): StallRow['reasons'] {
  const told = event.detail['reasons'];
  if (!isRecord(told)) return [];
  return Object.entries(told)
    .flatMap(([code, count]) => (isNumber(count) ? [[code, count] as const] : []))
    .toSorted((a, b) => b[1] - a[1]);
}

function unblockAfter(part: UnblockPart, event: ReportEvent): UnblockPart {
  if (event.event === 'unblock-take') {
    const issue = detailNumber(event, 'issue');
    if (issue === undefined) return part;
    return { ...part, taken: [...part.taken, { issue, holds: detailNumber(event, 'holds') ?? 0 }] };
  }
  if (event.event !== 'unblock-pass') return part;
  const { why } = event.detail;
  return { ...part, left: reasonsOf(event), why: isString(why) ? why : undefined };
}

function rowOf(event: ReportEvent, from: number, unblock: UnblockPart): StallRow {
  const roots = rootsOf(event);
  return {
    from,
    to: event.at,
    open: true,
    maxRuns: detailNumber(event, 'maxRuns') ?? 0,
    openPrs: detailNumber(event, 'openPrs') ?? 0,
    limit: detailNumber(event, 'limit') ?? 0,
    issues: detailNumber(event, 'issues') ?? 0,
    reasons: reasonsOf(event),
    rootCount: detailNumber(event, 'rootCount') ?? roots.length,
    roots,
    unblock,
  };
}

function stalledAgain(event: ReportEvent, current: StallRow | undefined): StallRow {
  const since = event.at - (detailNumber(event, 'minutes') ?? 0) * MINUTE_MS;
  return rowOf(event, current?.from ?? since, current?.unblock ?? NO_UNBLOCK);
}

function endsStall(event: ReportEvent): boolean {
  return event.event === 'flow-moving' || isStop(event) || STARTS.includes(event.event);
}

export function stallsOf(events: readonly ReportEvent[], until: number): readonly StallRow[] {
  const stalls: StallRow[] = [];
  let current: StallRow | undefined;
  for (const event of events) {
    if (event.event === 'flow-stalled') {
      current = stalledAgain(event, current);
      continue;
    }
    if (current === undefined) continue;
    if (endsStall(event)) {
      stalls.push({ ...current, to: event.at, open: false });
      current = undefined;
    } else current = { ...current, unblock: unblockAfter(current.unblock, event) };
  }
  return current === undefined ? stalls : [...stalls, { ...current, to: until }];
}
