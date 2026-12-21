import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';

export const OUTCOME_COLUMNS: readonly string[] = Object.freeze([
  'handed-off',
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

export function runEndsOf(events: readonly ReportEvent[]): readonly RunEnd[] {
  const ends: RunEnd[] = [];
  for (const event of events) {
    if (event.event !== 'run-ended' || event.runID === undefined) continue;
    const outcome = detailText(event, 'outcome') ?? 'other';
    const cause = detailText(event, 'cause');
    ends.push({
      runID: event.runID,
      slot: event.slot ?? slotOfRun(event.runID),
      at: event.at,
      outcome: outcomeOf({ outcome, cause }, detailText(event, 'reason')),
      cause,
      state: detailText(event, 'state'),
      harness: detailText(event, 'harness'),
      model: detailText(event, 'model'),
      tokens: detailNumber(event, 'tokens'),
    });
  }
  return ends;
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
