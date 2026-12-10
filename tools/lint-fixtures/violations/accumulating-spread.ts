export const collect = (items: readonly number[]): number[] =>
  items.reduce<number[]>((acc, item) => [...acc, item], []);
