import { describe, expect, it } from '@rstest/core';
import { LEASE_MS } from '@better-effect/zf-model';
import { beatStands, newMemory, waitOf } from '../src/beat-memory.ts';
import type { MemoryInput } from '../src/beat-memory.ts';

const GRID = 30_000;
const EVERY = 240_000;
const START = GRID * 1000;
const SILENCE_MS = 900_000;
const CALL_LIMIT_MS = 60_000;

function inputAt(now: number, gridMs?: number): MemoryInput {
  return {
    slot: 'mbp-worker-1',
    runId: 'run',
    log: {
      say: () => undefined,
      line: () => undefined,
      warn: () => undefined,
      event: () => undefined,
    },
    clock: { now: () => now },
    retry: { 'credentials-lost': 3 },
    breakerMs: 1,
    onEnd: () => undefined,
    intervalMs: EVERY,
    ...(gridMs === undefined ? {} : { gridMs }),
  };
}

function waitFrom(beatenAt: number, gridMs?: number): number {
  const memory = newMemory(START + 1_800_000);
  memory.beatenAt = beatenAt;
  return waitOf(memory, inputAt(beatenAt, gridMs));
}

function longestGap(offset: number, editMs: number, failEach: number): number {
  const memory = newMemory(START + offset + LEASE_MS);
  let now = START + offset;
  let longest = 0;
  memory.beatenAt = now;
  for (let turn = 1; turn <= 200; turn += 1) {
    now += waitOf(memory, inputAt(now, GRID));
    if (beatStands(memory, inputAt(now, GRID))) continue;
    const at = now;
    now += editMs;
    if (failEach > 0 && turn % failEach === 0) {
      memory.status = 'unknown';
      memory.failed = 'outage';
      memory.failures += 1;
      continue;
    }
    longest = Math.max(longest, now - memory.beatenAt);
    memory.status = 'verified';
    memory.failures = 0;
    memory.beatenAt = at;
    memory.leaseEnd = at + LEASE_MS;
  }
  return longest;
}

describe('beats on a common grid: unit tests generated from this BDD description: Given slots that claimed at different times, When each plans its next beat, Then the beats of all slots fall on the same marks of the grid and never later than the interval, a beat on a mark is not held back as too soon, a grid of 0 keeps the old times, a wait that is shorter than the grid stays as it is, and over many beats with slow and failed edits no gap comes near the silence limit or the lease', () => {
  it('[BGR-01] beats of three slots fall on the same mark, and none is later than its interval (valid)', () => {
    const at = [1000, 9000, 29_000].map((part) => START + part);
    const marks = at.map((beatenAt) => beatenAt + waitFrom(beatenAt, GRID));
    expect(new Set(marks)).toStrictEqual(new Set([START + EVERY]));
    expect(at.every((beatenAt, i) => (marks[i] ?? 0) - beatenAt <= EVERY)).toBe(true);
  });

  it('[BGR-02] the beat of the mark is due, and a beat right after another one is not (valid, invalid)', () => {
    const memory = newMemory(START + 1_800_000);
    memory.beatenAt = START + 29_000;
    expect(beatStands(memory, inputAt(START + EVERY, GRID))).toBe(false);
    expect(beatStands(memory, inputAt(START + 60_000, GRID))).toBe(true);
  });

  it('[BGR-03] with no grid the wait is the whole interval (invalid)', () => {
    expect([waitFrom(START + 1000), waitFrom(START + 1000, 0)]).toStrictEqual([EVERY, EVERY]);
  });

  it('[BGR-04] a grid that is longer than the interval gives a wait above 0 and not above the interval (exceptional)', () => {
    const wait = waitFrom(START + 1000, EVERY * 10);
    expect(wait > 0 && wait <= EVERY).toBe(true);
  });

  it('[BGR-05] over 200 beats no lease edit lands later than the interval and its own call time, at each start offset (valid)', () => {
    for (let offset = 0; offset < GRID; offset += 1000) {
      for (const editMs of [0, 1000, 31_000, CALL_LIMIT_MS]) {
        const gap = longestGap(offset, editMs, 0);
        expect(gap > EVERY - GRID && gap <= EVERY + editMs).toBe(true);
        expect(gap).toBeLessThan(SILENCE_MS);
      }
    }
  });

  it('[BGR-06] a beat whose edit fails is tried again off the grid, and the gap stays under the silence limit and the lease (exceptional)', () => {
    for (let offset = 0; offset < GRID; offset += 1000) {
      const gap = longestGap(offset, CALL_LIMIT_MS, 2);
      expect(gap).toBeLessThan(SILENCE_MS);
      expect(gap).toBeLessThan(LEASE_MS);
    }
  });
});
