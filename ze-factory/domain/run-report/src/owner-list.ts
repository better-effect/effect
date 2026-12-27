import { isArray, isNumber, isRecord } from '@better-effect/kernel/guards';
import type { OwnerList, OwnerRow } from './activity-types.ts';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';

const TELLS_OWNER: readonly ReportEvent['event'][] = Object.freeze(['owner-waits', 'flow-stalled']);

function rowOf(value: unknown): OwnerRow | undefined {
  if (!isRecord(value)) return undefined;
  const { issue, hours, holds } = value;
  return isNumber(issue) && isNumber(hours) && isNumber(holds)
    ? { issue, hours, holds }
    : undefined;
}

export function ownerListOf(events: readonly ReportEvent[]): OwnerList | undefined {
  const told = events.findLast(
    (event) => TELLS_OWNER.includes(event.event) && isArray(event.detail['owner']),
  );
  if (told === undefined) return undefined;
  const listed = told.detail['owner'];
  const rows = isArray(listed) ? listed.flatMap((each) => rowOf(each) ?? []) : [];
  return { at: told.at, count: detailNumber(told, 'ownerCount') ?? rows.length, rows };
}
