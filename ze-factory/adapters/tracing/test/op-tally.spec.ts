import { describe, expect, it } from '@rstest/core';
import { opTally, TOP_NAMES } from '../src/op-tally.ts';

describe('the count of the ops: unit tests generated from this BDD description: Given ops that ended, When the counts are taken, Then the names with the most ops come first with their count and their time, and the next minute starts at zero; When there is no op, Then there is no count; When there are many names, Then only the first ones are listed and all are summed', () => {
  it('[TRTL-01] the counts and the times add up by name, and a take starts again (valid)', () => {
    const tally = opTally();
    tally.add('a', 1.26);
    tally.add('b', 1);
    tally.add('b', 2);
    expect(tally.take()).toStrictEqual({
      ops: 3,
      names: 2,
      top: [
        ['b', 2, 3],
        ['a', 1, 1.3],
      ],
    });
    expect(tally.take()).toBeUndefined();
  });

  it('[TRTL-02] no op gives no count (invalid)', () => {
    expect(opTally().take()).toBeUndefined();
  });

  it('[TRTL-03] the list is bounded and the sum is not (exceptional)', () => {
    const tally = opTally();
    for (let name = 0; name < TOP_NAMES + 5; name += 1) tally.add(`op-${String(name)}`, 0);
    const taken = tally.take();
    expect(taken?.['ops']).toBe(TOP_NAMES + 5);
    expect(taken?.['top']).toHaveLength(TOP_NAMES);
  });
});
