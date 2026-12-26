import { isNumber, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { decodeEvent, isEventName } from '@better-effect/zf-model';
import type { EventName } from '@better-effect/zf-model';

export interface ReportEvent {
  readonly at: number;
  readonly slot: string | undefined;
  readonly runID: string | undefined;
  readonly issue?: number;
  readonly state?: string;
  readonly event: EventName | 'unlisted';
  readonly unlistedName?: string;
  readonly detail: Readonly<Record<string, unknown>>;
}
export interface ParsedEvents {
  readonly events: readonly ReportEvent[];
  readonly unreadable: number;
}

function eventOf(value: unknown): ReportEvent | undefined {
  const logged = decodeEvent(value);
  if (logged === undefined) return undefined;
  const { at, event, slot, runId, issue, state, detail = {} } = logged;
  return {
    at: Date.parse(at),
    slot,
    runID: runId,
    ...(issue === undefined ? {} : { issue }),
    ...(state === undefined ? {} : { state }),
    ...(isEventName(event) ? { event } : { event: 'unlisted' as const, unlistedName: event }),
    detail,
  };
}

const HEAD_SIZE = 64;
const AT_HEAD: Readonly<RegExp> = Object.freeze(/^\{"at":"([^"]+)"/u);

function beforeWindow(line: string, from: number | undefined): boolean {
  if (from === undefined) return false;
  const stamp = AT_HEAD.exec(line.slice(0, HEAD_SIZE))?.[1];
  return stamp !== undefined && Date.parse(stamp) < from;
}

export function parseEvents(text: string | undefined, from?: number): ParsedEvents {
  const events: ReportEvent[] = [];
  let unreadable = 0;
  for (const line of (text ?? '').split('\n')) {
    if (line.trim() === '' || beforeWindow(line, from)) continue;
    const parsed = parseJson(line);
    const event = parsed.kind === 'ok' ? eventOf(parsed.value) : undefined;
    if (event === undefined) unreadable += 1;
    else events.push(event);
  }
  return { events, unreadable };
}

export function detailText(event: ReportEvent, key: string): string | undefined {
  const value = event.detail[key];
  return isString(value) ? value : undefined;
}

export function detailNumber(event: ReportEvent, key: string): number | undefined {
  const value = event.detail[key];
  return isNumber(value) && Number.isFinite(value) ? value : undefined;
}

export function inWindow(
  events: readonly ReportEvent[],
  from: number,
  to = Number.POSITIVE_INFINITY,
): readonly ReportEvent[] {
  return events.filter((event) => event.at >= from && event.at <= to);
}
