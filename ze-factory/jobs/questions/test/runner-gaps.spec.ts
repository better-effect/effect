import { describe, it, expect } from '@rstest/core';
import { runnerGapsOf } from '../src/runner-gaps.ts';
import { at, ago, start, when } from './support/queue-world.ts';
const early = start(10, 'mac', ago(8));
const late = start(2, 'mac', ago(1), 2);
const gap = { from: at(8), until: at(2) };
describe('times when no runner worked', () => {
  it('[QRG-01] clips an interval to the previous report and ignores the open tail', () => {
    expect(runnerGapsOf([late, early], at(9))).toEqual([gap]);
    expect(runnerGapsOf([early, late], at(5))).toEqual([{ ...gap, from: at(5) }]);
    expect(runnerGapsOf([early], at(12))).toEqual([]);
  });
  it('[QRG-02] only includes intervals strictly over one hour', () => {
    expect(runnerGapsOf([early, start(7)], at(10))).toEqual([]);
    expect(runnerGapsOf([early, start(7 - 1 / 60)], at(10))).toHaveLength(1);
  });
  it('[QRG-03] another trusted machine fills the gap', () => {
    const other = start(11, 'win', ago(1), 3);
    expect(runnerGapsOf([early, other, late], at(11))).toEqual([]);
    expect(runnerGapsOf([early, { ...other, trusted: false }, late], at(11))).toEqual([gap]);
  });
  it('[QRG-04] the real end overrides a beat but the synthetic crash does not', () => {
    const end = (reason: string) =>
      when(
        8,
        3,
        `CONTRIBUTE END ${ago(3)} start=octo/mac@1 login=octo machine=mac reason=${reason} runs=0 outcomes=none live-claims=none`,
      );
    expect(runnerGapsOf([late, end('now'), early], at(11))).toEqual([]);
    expect(runnerGapsOf([late, end('crash'), early], at(11))).toEqual([gap]);
  });
  it('[QRG-05] three longest gaps survive', () => {
    const runs = [19, 16, 12, 7, 1].map((n, i) => start(n, 'mac', ago(n), i + 1));
    expect(runnerGapsOf(runs, at(19))).toEqual([
      { from: at(7), until: at(1) },
      { from: at(12), until: at(7) },
      { from: at(16), until: at(12) },
    ]);
  });
});
