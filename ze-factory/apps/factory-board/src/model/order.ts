import type { BoardComment } from './types.ts';

export function firstDiff(...diffs: readonly number[]): number {
  return diffs.find((diff) => diff !== 0) ?? 0;
}

export function textOrder(a: string, b: string): number {
  return Number(a > b) - Number(a < b);
}

export function slotOrder(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

export function timeOf(text: string): number {
  const time = Date.parse(text);
  return Number.isNaN(time) ? 0 : time;
}

export function given<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>>;
export function given(key: string, value: unknown): Readonly<Record<string, unknown>> {
  return value === undefined ? {} : { [key]: value };
}

export function newestFirst<T>(
  items: readonly T[],
  commentOf: (item: T) => BoardComment,
): readonly T[] {
  return items.toSorted((a, b) => {
    const [left, right] = [commentOf(a), commentOf(b)];
    return firstDiff(timeOf(right.updatedAt) - timeOf(left.updatedAt), right.id - left.id);
  });
}

export function groupOf<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): ReadonlyMap<string, readonly T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

export function countsOf(names: readonly string[]): readonly (readonly [string, number])[] {
  return [...groupOf(names, (name) => name)]
    .map(([name, group]) => [name, group.length] as const)
    .toSorted(([a, x], [b, y]) => firstDiff(y - x, textOrder(a, b)));
}

export function totalOf(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum;
}

export function mergedCounts(
  pairs: readonly (readonly [string, number])[],
): readonly (readonly [string, number])[] {
  const sums = new Map<string, number>();
  for (const [name, count] of pairs) sums.set(name, (sums.get(name) ?? 0) + count);
  return [...sums].toSorted(([a, x], [b, y]) => firstDiff(y - x, textOrder(a, b)));
}

export function runnerOfWorker(worker: string, author: string): readonly [string, string] {
  const [login = '', machine = 'unknown'] = worker.split('/');
  return worker.includes('/') ? [login, machine] : [author, 'unknown'];
}
