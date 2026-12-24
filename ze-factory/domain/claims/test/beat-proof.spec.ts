import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { applied, newMemory, proofOf } from '../src/beat-memory.ts';
import type { MemoryInput } from '../src/beat-memory.ts';
import { fakeLog, SAMPLE_RUN, SAMPLE_SLOT, SAMPLE_TIME } from '@better-effect/zf-testkit';

const MIN = 60_000;
const BEATEN = Object.freeze({
  result: Object.freeze({ kind: 'beaten' as const, leaseUntil: '2026-12-18T10:35:00Z' }),
  failed: undefined,
});

function inputAt(now: () => number): MemoryInput {
  return {
    slot: SAMPLE_SLOT,
    runId: SAMPLE_RUN,
    log: fakeLog(),
    clock: { now },
    retry: { 'credentials-lost': 1 },
    breakerMs: MIN,
    onEnd: () => ok(undefined),
  };
}

describe('proof of the beat: unit tests generated from this BDD description: Given the memory of a beat, When a beat verifies the claim while the lease holds, Then the proof has the time before the read and the new lease end (BPR-01); When the lease lapsed before the beat, the beat failed, the claim is lost or the beat stopped, Then there is no proof (BPR-02, BPR-03, BPR-04)', () => {
  it('[BPR-01] a beat within the lease gives a proof with the time of its start (valid)', () => {
    const memory = newMemory(SAMPLE_TIME + 30 * MIN);
    expect(proofOf(memory)).toBeUndefined();
    applied(
      memory,
      inputAt(() => SAMPLE_TIME + 5000),
      BEATEN,
      SAMPLE_TIME,
    );
    expect(proofOf(memory)).toStrictEqual({
      at: SAMPLE_TIME,
      leaseEnd: Date.parse(BEATEN.result.leaseUntil),
    });
  });

  it('[BPR-02] a beat after the lease lapsed gives none, and the next one does (invalid)', () => {
    const memory = newMemory(SAMPLE_TIME - 1);
    const input = inputAt(() => SAMPLE_TIME);
    applied(memory, input, BEATEN, SAMPLE_TIME);
    expect(proofOf(memory)).toBeUndefined();
    applied(memory, input, BEATEN, SAMPLE_TIME + MIN);
    expect(proofOf(memory)?.at).toBe(SAMPLE_TIME + MIN);
  });

  it('[BPR-03] an unknown read and a lost claim drop the proof (exceptional)', () => {
    const input = inputAt(() => SAMPLE_TIME);
    for (const result of [
      { kind: 'unknown' as const, failures: 1 },
      { kind: 'lost' as const, why: 'another run' },
    ]) {
      const memory = newMemory(SAMPLE_TIME + 30 * MIN);
      applied(memory, input, BEATEN, SAMPLE_TIME);
      applied(memory, input, { result, failed: undefined }, SAMPLE_TIME + 1);
      expect(proofOf(memory)).toBeUndefined();
    }
  });

  it('[BPR-04] a stopped beat has no proof (invalid)', () => {
    const memory = newMemory(SAMPLE_TIME + 30 * MIN);
    applied(
      memory,
      inputAt(() => SAMPLE_TIME),
      BEATEN,
      SAMPLE_TIME,
    );
    memory.stopped = true;
    expect(proofOf(memory)).toBeUndefined();
  });
});
