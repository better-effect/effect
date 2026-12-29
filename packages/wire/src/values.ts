export function holds(values: readonly unknown[], value: unknown): boolean {
  return values.some((other) => Object.is(other, value));
}

export function describeValue(value: unknown): string {
  if (typeof value === 'string') return `'${value}'`;
  if (typeof value === 'number') return String(value);
  if (value === null) return 'null';
  return typeof value;
}
