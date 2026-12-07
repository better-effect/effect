const seen = new Set<string>();
const owners = Object.freeze(new globalThis.WeakMap<object, string>());
export const LIMITS = Object.freeze({ inner: Object.freeze({ max: 3 }) });

export function remember(name: string, owner: object): boolean {
  owners.set(owner, name);
  return seen.size < LIMITS.inner.max;
}
