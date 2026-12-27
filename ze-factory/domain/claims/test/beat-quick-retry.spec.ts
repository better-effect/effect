import { describe, expect, it } from '@rstest/core';
import { BEAT_EVERY_MS, BEAT_RETRY_MS } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { QUICK_UNKNOWN_READS, newMemory, waitOf } from '../src/beat-memory.ts';
import type { MemoryInput } from '../src/beat-memory.ts';

const NOW = Date.UTC(2026, 11, 24, 4, 13, 0);
const BREAKER_MS = 300_000;
const LEASE_MS = 30 * 60_000;

function input(): MemoryInput {
  return {
    slot: 'hd-worker-6',
    runId: 'run-1',
    log: {
      say: () => undefined,
      line: () => undefined,
      warn: () => undefined,
      event: () => undefined,
    },
    clock: { now: () => NOW },
    retry: { 'credentials-lost': 2 },
    breakerMs: BREAKER_MS,
    onEnd: () => undefined,
  };
}

function waitAfter(failures: number, failed: FailureClass, retryAt?: number): number {
  const memory = newMemory(NOW + LEASE_MS);
  memory.status = 'unknown';
  memory.failures = failures;
  memory.failed = failed;
  memory.retryAt = retryAt;
  return waitOf(memory, input());
}

describe('the wait of the beat after an unknown read: unit tests generated from this BDD description: Given a beat whose read of the markers failed with an outage or a rate limit while the lease still holds, When the beat picks the time of its next read, Then the first unknown reads retry after 30 seconds instead of a whole breaker time, so a follow-up is not held for 5 minutes by one lost call, a longer outage still backs off to the breaker time, a named reset time wins, and a beat that knows its ownership waits its usual interval', () => {
  it('[BQR-01] the first unknown reads of an outage or a rate limit with no reset time retry after 30 seconds (valid)', () => {
    for (let failures = 1; failures <= QUICK_UNKNOWN_READS; failures += 1) {
      expect(waitAfter(failures, 'outage')).toBe(BEAT_RETRY_MS);
      expect(waitAfter(failures, 'rate-limited')).toBe(BEAT_RETRY_MS);
    }
  });

  it('[BQR-02] an outage that lasts past the quick reads backs off to the breaker time (invalid)', () => {
    expect(waitAfter(QUICK_UNKNOWN_READS + 1, 'outage')).toBe(BREAKER_MS);
  });

  it('[BQR-03] a reset time that the answer names wins over the quick retry (exceptional)', () => {
    expect(waitAfter(1, 'rate-limited', NOW + 90_000)).toBe(90_000);
  });

  it('[BQR-04] a known ownership waits the beat interval, and another class retries at the retry time (valid)', () => {
    const memory = newMemory(NOW + LEASE_MS);
    expect(waitOf(memory, input())).toBe(BEAT_EVERY_MS);
    expect(waitAfter(5, 'unrecognized')).toBe(BEAT_RETRY_MS);
  });
});
