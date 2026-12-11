export const sum = (list: readonly number[]): number => {
  let total = 0;
  for (let index = 0; index < list.length; index++) {
    total += list[index] ?? 0;
  }
  return total;
};
