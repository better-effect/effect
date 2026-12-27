import { untilAborted } from './ops.ts';
import type { Deferred } from './ops.ts';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

export interface Failure {
  readonly label: 'Failure';
  readonly n: number;
}

export function failure(n: number): Failure {
  return { label: 'Failure', n };
}

export function id<K extends string | number>(key: K): K {
  return key;
}

export async function releasedOrAborted(
  gate: Deferred<undefined> | undefined,
  signal: AbortSignal,
): Promise<void> {
  await Promise.race([gate?.promise, untilAborted(signal)]);
}
