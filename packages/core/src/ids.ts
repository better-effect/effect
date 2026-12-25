import { notImplemented } from '@better-effect/kernel';

/**
 * A source of UUIDs and random bytes: the type of the `ids` dep of an op.
 *
 * @see https://better-effect.dev/api/core/IdSource
 */
export interface IdSource {
  readonly randomUUID: () => string;
  readonly randomBytes: (length: number) => Uint8Array;
}

/**
 * The `IdSource` of an app: random values of the platform `crypto`.
 *
 * @see https://better-effect.dev/api/core/cryptoIds
 */
export const cryptoIds: IdSource = Object.freeze({
  randomUUID: notImplemented,
  randomBytes: notImplemented,
});
