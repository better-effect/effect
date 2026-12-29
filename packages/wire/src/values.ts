export function holds(values: readonly unknown[], value: unknown): boolean {
  return values.some((other) => Object.is(other, value));
}
