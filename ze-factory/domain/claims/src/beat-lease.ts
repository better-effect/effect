import { BEAT_RETRY_MS } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';

export const GIVE_UP_MARGIN_MS = 2 * BEAT_RETRY_MS;
const FATAL_CLASS: FailureClass = 'credentials-lost';

export function leaseEndOf(leaseUntil: string | undefined, fallback: number): number {
  const parsed = leaseUntil === undefined ? Number.NaN : Date.parse(leaseUntil);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function giveUpAt(leaseEnd: number): number {
  return leaseEnd - GIVE_UP_MARGIN_MS;
}

export function giveUpDue(input: {
  readonly failed: FailureClass | undefined;
  readonly failures: number;
  readonly budget: number;
  readonly now: number;
  readonly leaseEnd: number;
}): boolean {
  if (input.failed === FATAL_CLASS) return input.failures >= input.budget;
  return input.now >= giveUpAt(input.leaseEnd);
}

export function retryWait(input: {
  readonly base: number;
  readonly now: number;
  readonly leaseEnd: number;
}): number {
  return Math.min(input.base, Math.max(0, giveUpAt(input.leaseEnd) - input.now));
}

export function ownerWaitMs(input: {
  readonly base: number;
  readonly now: number;
  readonly leaseEnd: number;
  readonly retryAt: number | undefined;
}): number {
  const reset = input.retryAt === undefined ? 0 : input.retryAt - input.now;
  if (reset > 0) return reset;
  const capped = retryWait(input);
  return capped > 0 ? capped : Math.max(input.base, BEAT_RETRY_MS);
}
