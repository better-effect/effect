import { panic } from '@better-effect/core';

const table = new Map<string, number>([['a', 1]]);

export const lookup = (key: string): number => {
  const value = table.get(key);
  if (value === undefined) {
    return panic(new RangeError(`missing key: ${key}`));
  }
  return value;
};
