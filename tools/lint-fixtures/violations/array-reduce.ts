export const indexByLength = (items: readonly string[]): Record<string, number> =>
  items.reduce<Record<string, number>>((index, item) => {
    index[item] = item.length;
    return index;
  }, {});
