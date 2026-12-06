export const absent = (value: unknown): boolean => value == null;

export const same = (left: unknown, right: unknown): boolean => left === right;

export const label = (count: number): string => `total: ${String(count)}`;

export const copy = (count: number): number => {
  let next = count;
  next += 1;
  return next;
};
