import type { FailureClass } from './model.ts';

export const OWNER_UNKNOWN_PREFIX = 'ownership-unknown: ';

export const OWNER_WAIT_CLASSES: readonly FailureClass[] = Object.freeze([
  'outage',
  'rate-limited',
]);

export function ownerWaits(cls: FailureClass | undefined): boolean {
  return cls !== undefined && OWNER_WAIT_CLASSES.includes(cls);
}

export function ownerUnknownCause(cls: FailureClass): string {
  return `${OWNER_UNKNOWN_PREFIX}${cls}`;
}

export function ownerWaitClassOf(cause: string | undefined): FailureClass | undefined {
  if (cause?.startsWith(OWNER_UNKNOWN_PREFIX) !== true) return undefined;
  const rest = cause.slice(OWNER_UNKNOWN_PREFIX.length);
  return OWNER_WAIT_CLASSES.find((cls) => cls === rest);
}
