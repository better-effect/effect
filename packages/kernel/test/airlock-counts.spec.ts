import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';

class Refused extends NamedError('Refused')<{ cause: unknown }> {
  readonly transient = false as const;
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].filter(isCount)[0] ?? 0;

describe('[kernel] airlock times bounds', () => {
  it('[PC-042:10] [regression] a bigint times is refused at creation and the classifier never runs', () => {
    expect(typeof asCount(2n)).toBe('bigint');
    let classified = 0;
    const create = (): unknown =>
      airlock({
        classify: (thrown): Refused => {
          classified += 1;
          return new Refused({ cause: thrown });
        },
        times: asCount(2n),
      });
    expect(create).toThrow(RangeError);
    expect(create).toThrow(/times/u);
    expect(classified).toBe(0);
  });
});
