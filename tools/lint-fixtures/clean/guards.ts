const table = new Map<string, number>([['a', 1]]);

export const lookup = (key: string): number => {
  const value = table.get(key);
  if (value === undefined) {
    throw new Error(`missing key: ${key}`);
  }
  return value;
};
