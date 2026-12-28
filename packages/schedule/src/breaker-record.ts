import { isArray, isNonNegativeSafeInteger, isRecord } from '@better-effect/kernel/guards';

/**
 * The plain JSON state of one `breaker`, as a store holds it.
 * @see https://better-effect.dev/api/schedule/BreakerRecord
 */
export interface BreakerRecord {
  readonly state: 'closed' | 'open' | 'half-open';
  readonly period: number;
  readonly failures: number;
  readonly openedAt: number;
  readonly successes: number;
  readonly trials: readonly number[];
}

export interface Limits {
  readonly failureThreshold: number;
  readonly open: number;
  readonly halfOpenTrials: number;
  readonly trialLimit: number;
}

export interface Ticket {
  readonly period: number;
  readonly slot?: number;
}

export type Ending = 'success' | 'failure' | 'abort';

export type Admission =
  | { readonly record: BreakerRecord; readonly ticket: Ticket; readonly retryAfter?: undefined }
  | { readonly record: BreakerRecord; readonly retryAfter: number; readonly ticket?: undefined };

export const FRESH_RECORD: BreakerRecord = Object.freeze({
  state: 'closed',
  period: 0,
  failures: 0,
  openedAt: 0,
  successes: 0,
  trials: Object.freeze([]),
});

function isState(value: unknown): value is BreakerRecord['state'] {
  return value === 'closed' || value === 'open' || value === 'half-open';
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function trialsOf(value: unknown): readonly number[] | undefined {
  if (!isArray(value)) return undefined;
  const copy = [...value];
  return copy.every(isTime) ? copy : undefined;
}

export function recordOf(value: unknown): BreakerRecord {
  if (!isRecord(value)) return FRESH_RECORD;
  const { state, period, failures, openedAt, successes, trials } = value;
  const running = trialsOf(trials);
  if (!isState(state) || running === undefined) return FRESH_RECORD;
  if (
    !isNonNegativeSafeInteger(period) ||
    !isNonNegativeSafeInteger(failures) ||
    !isNonNegativeSafeInteger(successes) ||
    !isTime(openedAt)
  ) {
    return FRESH_RECORD;
  }
  return { state, period, failures, openedAt, successes, trials: running };
}

function after(period: number): number {
  return period === Number.MAX_SAFE_INTEGER ? 0 : period + 1;
}

function twoSumError(left: number, right: number, sum: number): number {
  const rightVirtual = sum - left;
  const leftVirtual = sum - rightVirtual;
  return left - leftVirtual + (right - rightVirtual);
}

function twoDiff(left: number, right: number): { readonly value: number; readonly error: number } {
  const value = left - right;
  const rightVirtual = left - value;
  const leftVirtual = value + rightVirtual;
  return {
    value,
    error: left - leftVirtual + (rightVirtual - right),
  };
}

function nextUp(value: number): number {
  if (value === 0) return Number.MIN_VALUE;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) + (value > 0 ? 1n : -1n));
  return bits.getFloat64(0);
}

function deadline(now: number, wait: number): number {
  const sum = now + wait;
  if (!Number.isFinite(sum)) return Number.MAX_VALUE;
  return twoSumError(now, wait, sum) > 0 ? nextUp(sum) : sum;
}

export function waitLeft(record: BreakerRecord, limits: Limits, now: number): number {
  const elapsed = twoDiff(now, record.openedAt);
  if (!Number.isFinite(elapsed.value)) {
    return elapsed.value > 0 ? 0 : Number.MAX_VALUE;
  }
  const remaining = twoDiff(limits.open, elapsed.value);
  const error = remaining.error - elapsed.error;
  if (remaining.value < 0 || (remaining.value === 0 && error <= 0)) return 0;
  const roundedUp = Math.ceil(remaining.value);
  return Number.isInteger(remaining.value) && error > 0
    ? Math.min(roundedUp + 1, Number.MAX_VALUE)
    : roundedUp;
}

function admitTrial(record: BreakerRecord, limits: Limits, now: number): Admission {
  const running = record.trials.filter((end) => end > now);
  if (running.length > 0 && record.successes + running.length >= limits.halfOpenTrials) {
    return { record, retryAfter: 0 };
  }
  const slot = deadline(now, limits.trialLimit);
  return {
    record: { ...record, trials: [...running, slot] },
    ticket: { period: record.period, slot },
  };
}

export function admit(record: BreakerRecord, limits: Limits, now: number): Admission {
  if (record.state === 'closed') return { record, ticket: { period: record.period } };
  if (record.state === 'half-open') return admitTrial(record, limits, now);
  const left = waitLeft(record, limits, now);
  if (left > 0) return { record, retryAfter: left };
  const period = after(record.period);
  return admitTrial(
    { ...record, state: 'half-open', period, successes: 0, trials: [] },
    limits,
    now,
  );
}

function opened(record: BreakerRecord, now: number): BreakerRecord {
  return { ...FRESH_RECORD, state: 'open', period: after(record.period), openedAt: now };
}

function afterClosed(
  record: BreakerRecord,
  ending: Ending,
  limits: Limits,
  now: number,
): BreakerRecord {
  if (ending === 'abort') return record;
  if (ending === 'success') return record.failures === 0 ? record : { ...record, failures: 0 };
  const failures = record.failures + 1;
  return failures >= limits.failureThreshold ? opened(record, now) : { ...record, failures };
}

function without(trials: readonly number[], slot: number | undefined): readonly number[] {
  const at = slot === undefined ? -1 : trials.indexOf(slot);
  return at === -1 ? trials : trials.filter((_end, index) => index !== at);
}

function afterTrial(
  record: BreakerRecord,
  slot: number | undefined,
  ending: Exclude<Ending, 'failure'>,
  limits: Limits,
): BreakerRecord {
  const trials = without(record.trials, slot);
  if (ending === 'abort') return trials === record.trials ? record : { ...record, trials };
  const successes = record.successes + 1;
  return successes >= limits.halfOpenTrials
    ? { ...FRESH_RECORD, period: after(record.period) }
    : { ...record, successes, trials };
}

export function afterEnding(
  record: BreakerRecord,
  ticket: Ticket,
  ending: Ending,
  limits: Limits,
  now: number,
): BreakerRecord {
  if (record.period !== ticket.period || record.state === 'open') return record;
  if (record.state === 'closed') return afterClosed(record, ending, limits, now);
  return ending === 'failure'
    ? opened(record, now)
    : afterTrial(record, ticket.slot, ending, limits);
}
