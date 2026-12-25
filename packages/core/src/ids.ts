import { panic } from '@better-effect/kernel';

const MAX_RANDOM_VALUES_BYTES = 65_536;

/**
 * A source of UUIDs and random bytes: the type of the `ids` dep of an op.
 *
 * @see https://better-effect.dev/api/core/IdSource
 */
export interface IdSource {
  readonly randomUUID: () => string;
  readonly randomBytes: (length: number) => Uint8Array;
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  return typeof value;
}

function randomBytes(length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length < 0) {
    const shown = describeValue(length);
    return panic(
      new RangeError(`randomBytes: length must be a whole number of 0 or more, got ${shown}`),
    );
  }
  const bytes = new Uint8Array(length);
  for (let start = 0; start < length; start += MAX_RANDOM_VALUES_BYTES) {
    globalThis.crypto.getRandomValues(bytes.subarray(start, start + MAX_RANDOM_VALUES_BYTES));
  }
  return bytes;
}

/**
 * The `IdSource` of an app: random values of the platform `crypto`.
 *
 * @see https://better-effect.dev/api/core/cryptoIds
 */
export const cryptoIds: IdSource = Object.freeze({
  randomUUID: () => globalThis.crypto.randomUUID(),
  randomBytes,
});
