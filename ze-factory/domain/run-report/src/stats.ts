export function compared(left: number, right: number): number | undefined {
  return left === right ? undefined : left - right;
}

export function medianOf(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  const low = sorted[middle - 1] ?? high;
  return sorted.length % 2 === 1 ? high : (low + high) / 2;
}

export function percentileOf(values: readonly number[], percent: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = values.toSorted((left, right) => left - right);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((percent / 100) * sorted.length)));
  return sorted[rank - 1];
}

export function maxOf(values: readonly number[]): number | undefined {
  return values.length === 0 ? undefined : Math.max(...values);
}

export function sumOf(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function groupBy<A>(
  items: readonly A[],
  keyOf: (item: A) => string,
): ReadonlyMap<string, readonly A[]> {
  const groups = new Map<string, A[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

export function counted(keys: readonly string[]): readonly (readonly [string, number])[] {
  const groups = groupBy(keys, (key) => key);
  return [...groups.entries()]
    .map(([key, items]): readonly [string, number] => [key, items.length])
    .toSorted((left, right) => compared(right[1], left[1]) ?? left[0].localeCompare(right[0]));
}
