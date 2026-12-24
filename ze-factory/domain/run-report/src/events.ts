import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

export interface ReportEvent {
  readonly at: number;
  readonly slot: string | undefined;
  readonly runID: string | undefined;
  readonly event: string;
  readonly detail: Readonly<Record<string, unknown>>;
}
export interface ParsedEvents {
  readonly events: readonly ReportEvent[];
  readonly unreadable: number;
}

function eventOf(value: unknown): ReportEvent | undefined {
  if (!isRecord(value)) return undefined;
  const { at, event, slot, detail } = value;
  const stored = value['runId'];
  if (!isString(at) || !isString(event)) return undefined;
  const time = Date.parse(at);
  if (!Number.isFinite(time)) return undefined;
  return {
    at: time,
    slot: isString(slot) ? slot : undefined,
    runID: isString(stored) ? stored : undefined,
    event,
    detail: isRecord(detail) ? detail : {},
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

export function inWindow(events: readonly ReportEvent[], from: number): readonly ReportEvent[] {
  return events.filter((event) => event.at >= from);
}
