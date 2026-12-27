import { describe, expect, it } from '@rstest/core';
import { fakeClock } from '@better-effect/kernel';
import { LOAD_FACTOR, LOAD_MAX_WAIT_MS, loadGate } from '../src/load-gate.ts';

const NOW = 1_800_000_000_000;
const CORES = 16;
const BUSY = LOAD_FACTOR * CORES + 1;

function gateOf(loads: number[], clock = fakeClock({ now: NOW }), perCore?: number) {
  return {
    clock,
    gate: loadGate({ load: () => loads.shift() ?? 0, cores: CORES, clock, perCore }),
  };
}

describe('load gate: unit tests generated from this BDD description: Given the one-minute load average, the number of cores and a clock, When a long job asks whether the machine is too busy, Then a load over 1.25 times the cores says busy, a load at or under it says free, and a machine that stays busy for longer than the wait limit lets one job through, so a foreign process that holds the load high never stops the queue for good, and a factor of the config takes the place of 1.25 and a factor of 0 turns the gate off (LG-01 to LG-06)', () => {
  it('[LG-01] the factor is 1.25 and the wait limit is ten minutes (valid)', () => {
    expect(LOAD_FACTOR).toBe(1.25);
    expect(LOAD_MAX_WAIT_MS).toBe(600_000);
  });

  it('[LG-02] a load at or under 1.25 times the cores is free and a load over it is busy (valid, invalid)', () => {
    const { gate } = gateOf([LOAD_FACTOR * CORES, BUSY, 0.1]);
    expect(gate()).toBe(false);
    expect(gate()).toBe(true);
    expect(gate()).toBe(false);
  });

  it('[LG-03] a machine that stays busy for the wait limit lets one job through and then asks again from the start (exceptional)', async () => {
    const { gate, clock } = gateOf(Array.from({ length: 20 }, () => BUSY));
    expect(gate()).toBe(true);
    await clock.advance(LOAD_MAX_WAIT_MS - 1);
    expect(gate()).toBe(true);
    await clock.advance(1);
    expect(gate()).toBe(false);
    expect(gate()).toBe(true);
  });

  it('[LG-04] a free reading in between resets the wait, so a short dip never lets a later busy stretch through early (valid)', async () => {
    const { gate, clock } = gateOf([BUSY, 1, BUSY, BUSY]);
    expect(gate()).toBe(true);
    await clock.advance(LOAD_MAX_WAIT_MS - 1);
    expect(gate()).toBe(false);
    expect(gate()).toBe(true);
    await clock.advance(LOAD_MAX_WAIT_MS - 1);
    expect(gate()).toBe(true);
  });

  it('[LG-05] a load that is not a number or is negative counts as free, and an infinite load counts as busy (exceptional)', () => {
    const { gate } = gateOf([Number.NaN, -3, Number.POSITIVE_INFINITY]);
    expect(gate()).toBe(false);
    expect(gate()).toBe(false);
    expect(gate()).toBe(true);
  });

  it('[LG-06] a factor of the config takes the place of 1.25, and 0 turns the gate off (valid, exceptional)', () => {
    const { gate } = gateOf([1.9 * CORES, 2.1 * CORES], undefined, 2);
    expect(gate()).toBe(false);
    expect(gate()).toBe(true);
    expect(gateOf([100 * CORES], undefined, 0).gate()).toBe(false);
  });
});
