import { err, unwrap } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export const INVALID_MEMO_KEY_MESSAGE =
  'memo: a key must be a string, number, bigint, boolean, null or undefined; got ';

export function refuseCapacity(capacity: number): never {
  return unwrap<never, RangeError>(
    err(new RangeError(`memo: capacity must be a positive integer, got ${String(capacity)}`)),
  );
}

export function refuseKey(kind: string): never {
  return unwrap<never, TypeError>(err(new TypeError(`${INVALID_MEMO_KEY_MESSAGE}${kind}`)));
}

export function endWith(ending: Result<never, never>): never {
  return unwrap(ending);
}

export async function abortedBy(reason: unknown): Promise<never> {
  return unwrap({ kind: 'aborted', reason });
}
