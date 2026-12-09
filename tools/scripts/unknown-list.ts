export function isUnknownList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}
