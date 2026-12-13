export const firstBig = (list: readonly number[]): number | undefined =>
  list.filter((item) => item > 1)[0];
