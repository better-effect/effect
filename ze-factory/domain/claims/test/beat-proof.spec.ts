import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { applied, newMemory, proofOf, standingOf } from '../src/beat-memory.ts';
import { GIVE_UP_MARGIN_MS } from '../src/beat-lease.ts';
import type { MemoryInput } from '../src/beat-memory.ts';
import { BEAT_RETRY_MS } from '@better-effect/zf-model';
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

describe('proof of the beat: unit tests generated from this BDD description: Given the memory of a beat, When a beat verifies the claim while the lease holds, Then the proof has the time before the read and the new lease end (BPR-01); When the lease lapsed before the beat, the beat failed, the claim is lost or the beat stopped, Then there is no proof (BPR-02, BPR-03, BPR-04); When the lease lapsed while the edit of the beat was on its way, Then there is no proof, although the read was in time (BPR-05); When the lease lapsed, Then the standing is broken from that moment until a clean beat whose read is at least 30 seconds after the late one (BPR-06); When a beat has no time of its read, Then it gives no proof (BPR-07)', () => {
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

  it('[BPR-05] a read one second before the lease end and an edit 20 seconds after it give no proof (exceptional)', () => {
    const end = SAMPLE_TIME + MIN;
    const memory = newMemory(end);
    applied(
      memory,
      inputAt(() => end + 20_000),
      BEATEN,
      end - 1000,
    );
    expect(proofOf(memory)).toBeUndefined();
    expect(standingOf(memory, end + 20_000)).toBe('broken');
  });

  it('[BPR-06] a lapsed lease breaks the standing, and only a clean beat 30 seconds after the late one mends it (exceptional)', () => {
    const memory = newMemory(SAMPLE_TIME);
    const end = SAMPLE_TIME - GIVE_UP_MARGIN_MS;
    expect(standingOf(memory, end - 1)).toBe('sound');
    expect(standingOf(memory, end)).toBe('broken');
    const input = inputAt(() => SAMPLE_TIME);
    for (const [readAt, standing] of [
      [SAMPLE_TIME, 'broken'],
      [SAMPLE_TIME + BEAT_RETRY_MS - 1, 'broken'],
      [SAMPLE_TIME + BEAT_RETRY_MS, 'sound'],
    ] as const) {
      applied(memory, input, BEATEN, readAt);
      expect(standingOf(memory, readAt)).toBe(standing);
      expect(proofOf(memory) !== undefined).toBe(standing === 'sound');
    }
  });

  it('[BPR-07] a beat with no time of its read gives no proof (invalid)', () => {
    const memory = newMemory(SAMPLE_TIME + 30 * MIN);
    applied(
      memory,
      inputAt(() => SAMPLE_TIME),
      BEATEN,
    );
    expect(proofOf(memory)).toBeUndefined();
  });
});
