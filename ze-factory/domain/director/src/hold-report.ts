import { boundedEvidence } from '@better-effect/zf-model';
import type { HoldRecord } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';

export type HoldEventKind =
  | 'hold-start'
  | 'hold-probe'
  | 'hold-lifted'
  | 'hold-escalated'
  | 'slot-parked'
  | 'slot-unparked';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const START_HELD_MAX = 5;
const CLOCK_FROM = 11;
const CLOCK_TO = 16;

export const ESCALATION_HEAD = 'NEEDS-HUMAN hold';

function clockOf(stamp: string): string {
  return stamp.slice(CLOCK_FROM, CLOCK_TO);
}

function sayOf(kind: HoldEventKind, record: HoldRecord, minutes: number): string | undefined {
  const name = `${record.scope} ${record.cause}`;
  if (kind === 'hold-start' || kind === 'slot-parked') {
    return `contribute: held (${name}): ${record.evidence}. Next try at ${clockOf(record.nextProbeAt)}.`;
  }
  if (kind === 'hold-lifted' || kind === 'slot-unparked') {
    return `contribute: hold lifted (${name}) after ${String(minutes)} minutes.`;
  }
  return undefined;
}

export function holdEvent(
  log: Log,
  kind: HoldEventKind,
  record: HoldRecord,
  extra: Readonly<Record<string, string | number | boolean>> = {},
): void {
  const said = sayOf(kind, record, typeof extra['minutes'] === 'number' ? extra['minutes'] : 0);
  if (said !== undefined) log.say(said);
  log.event({
    event: kind,
    detail: {
      scope: record.scope,
      cause: record.cause,
      attempt: record.attempt,
      nextProbeAt: record.nextProbeAt,
      evidence: record.evidence,
      ...extra,
    },
  });
}

export function heldMinutes(record: HoldRecord, now: number): number {
  const since = Date.parse(record.since);
  return Number.isNaN(since) ? 0 : Math.max(0, Math.round((now - since) / MINUTE_MS));
}

export function heldWord(record: HoldRecord): string {
  return `held=${record.scope}:${record.cause}@${record.since}>next${record.nextProbeAt}`;
}

export interface StartNoteFacts {
  readonly holds: readonly HoldRecord[];
  readonly dirty: string;
  readonly newerSelf: boolean;
  readonly healFailed: string;
}

function countOf(text: string): number {
  return text === '' ? 0 : text.split('\n').length;
}

export function startNotesOf(facts: StartNoteFacts): readonly string[] {
  const held = facts.holds.slice(0, START_HELD_MAX).map(heldWord);
  const dirty = countOf(facts.dirty);
  const healed = countOf(facts.healFailed);
  return [
    ...held,
    ...(dirty > 0 ? [`dirty-main=${String(dirty)}`] : []),
    ...(facts.newerSelf ? ['newer-self=yes'] : []),
    ...(healed > 0 ? [`heal-failed=${String(healed)}`] : []),
  ];
}

export function escalationPending(record: HoldRecord, now: number, escalateMs: number): boolean {
  const since = Date.parse(record.since);
  if (Number.isNaN(since) || now - since < escalateMs) return false;
  if (record.escalatedAt === null) return true;
  const posted = Date.parse(record.escalatedAt);
  return !Number.isNaN(posted) && now - posted >= DAY_MS;
}

export function escalationText(record: HoldRecord, now: number): string {
  return [
    `${ESCALATION_HEAD} ${record.scope} ${record.cause}`,
    `since=${record.since} held-minutes=${String(heldMinutes(record, now))} attempts=${String(record.attempt)}`,
    `evidence: ${boundedEvidence(record.evidence)}`,
    'The runner keeps probing by itself and resumes when the cause is gone.',
  ].join('\n');
}
