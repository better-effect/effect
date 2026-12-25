import { describe, expect, it } from '@rstest/core';
import { cpuTimesOf } from '../src/cpu-times.ts';

function coreOf(user: number, idle: number) {
  return { times: { user, nice: 1, sys: 2, idle, irq: 0 } };
}

describe('the CPU time of the machine: unit tests generated from this BDD description: Given the times of the cores, When they are summed, Then the busy time is all but the idle time (CPT-01), no core gives no time (CPT-02), and a time that is no number stays visible as such, so that the queue does not use it (CPT-03)', () => {
  it('[CPT-01] the busy time is the sum over the cores without the idle time (valid)', () => {
    expect(cpuTimesOf([coreOf(10, 90), coreOf(30, 70)])).toStrictEqual({ busy: 46, total: 206 });
  });

  it('[CPT-02] no core gives no time (invalid)', () => {
    expect(cpuTimesOf([])).toStrictEqual({ busy: 0, total: 0 });
  });

  it('[CPT-03] a time that is no number is not hidden (exceptional)', () => {
    expect(cpuTimesOf([coreOf(Number.NaN, 1)]).busy).toBeNaN();
  });
});
