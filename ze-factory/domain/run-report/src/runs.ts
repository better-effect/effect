import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';

export const OUTCOME_COLUMNS: readonly string[] = Object.freeze([
  'handed-off',
  'no-turn',
  'completed',
  'failed',
  'blocked',
  'stopped',
]);
export const UNKNOWN_STATE = 'unknown';
export const CAUSE_WIDTH = 60;

export interface RunEnd {
  readonly runID: string;
  readonly slot: string;
  readonly at: number;
  readonly outcome: string;
  readonly cause: string | undefined;
  readonly state: string | undefined;
  readonly harness: string | undefined;
  readonly model: string | undefined;
  readonly tokens: number | undefined;
}

export function outcomeOf(
  end: Pick<RunEnd, 'outcome' | 'cause'>,
  reason: string | undefined,
): string {
  if (reason === 'stopped' || (end.cause ?? '').startsWith('stopped')) return 'stopped';
  return OUTCOME_COLUMNS.includes(end.outcome) ? end.outcome : 'other';
}

function filledTokens(events: readonly ReportEvent[]): ReadonlyMap<string, number> {
  const filled = new Map<string, number>();
  for (const event of events) {
    const tokens = detailNumber(event, 'tokens');
    if (event.event === 'trace-usage-filled' && event.runID !== undefined && tokens !== undefined) {
      filled.set(event.runID, tokens);
    }
  }
  return filled;
}

export function noRunIDCount(events: readonly ReportEvent[]): number {
  return events.filter((event) => event.event === 'run-ended' && event.runID === undefined).length;
}

export function unpostedCount(events: readonly ReportEvent[]): number {
  const open = new Set<string>();
  let anonymous = 0;
  for (const event of events) {
    if (event.event === 'trace-unposted') {
      if (event.runID === undefined) anonymous += 1;
      else open.add(event.runID);
    }
    if (event.event === 'trace-posted' && event.runID !== undefined) open.delete(event.runID);
  }
  return open.size + anonymous;
}

export function runEndsOf(events: readonly ReportEvent[]): readonly RunEnd[] {
  const filled = filledTokens(events);
  const ends = new Map<string, RunEnd>();
  for (const event of events) {
    if (event.event !== 'run-ended' || event.runID === undefined) continue;
    const outcome = detailText(event, 'outcome') ?? 'other';
    const cause = detailText(event, 'cause');
    const end: RunEnd = {
      runID: event.runID,
      slot: event.slot ?? slotOfRun(event.runID),
      at: event.at,
      outcome: outcomeOf({ outcome, cause }, detailText(event, 'reason')),
      cause,
      state: detailText(event, 'state'),
      harness: detailText(event, 'harness'),
      model: detailText(event, 'model'),
      tokens: filled.get(event.runID) ?? detailNumber(event, 'tokens'),
    };
    const earlier = ends.get(event.runID);
    if (earlier === undefined || earlier.at <= end.at) ends.set(event.runID, end);
  }
  return [...ends.values()];
}

export function slotOfRun(runID: string): string {
  const tail = runID.split('/').pop() ?? runID;
  return tail.split('@')[0] ?? tail;
}

const STAMP: Readonly<RegExp> = Object.freeze(/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u);

export function claimedAtOf(runID: string): number | undefined {
  const match = STAMP.exec(runID);
  if (match === null) return undefined;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    return undefined;
  }
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

export function causeKey(cause: string | undefined): string {
  const text = (cause ?? 'none').replaceAll(/\s+/gu, ' ').trim();
  return text === '' ? 'none' : text.slice(0, CAUSE_WIDTH);
}
