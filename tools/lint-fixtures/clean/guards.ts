const table: Map<string, number> = new Map([['a', 1]]);

export const lookup = (key: string): number => {
  const value = table.get(key);
  if (value === undefined) {
    throw new RangeError(`missing key: ${key}`);
  }
  return value;
};
