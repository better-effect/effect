import { describe, expect, it } from '@rstest/core';
import { beatStands, newMemory, waitOf } from '../src/beat-memory.ts';
import type { MemoryInput } from '../src/beat-memory.ts';

const GRID = 30_000;
const EVERY = 240_000;
const START = GRID * 1000;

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

describe('beats on a common grid: unit tests generated from this BDD description: Given slots that claimed at different times, When each plans its next beat, Then the beats of all slots fall on the same marks of the grid and never later than the interval, a beat on a mark is not held back as too soon, a grid of 0 keeps the old times, and a wait that is shorter than the grid stays as it is', () => {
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
});
