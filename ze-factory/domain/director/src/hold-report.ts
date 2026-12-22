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

export function holdEvent(
  log: Log,
  kind: HoldEventKind,
  record: HoldRecord,
  extra: Readonly<Record<string, string | number | boolean>> = {},
): void {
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
