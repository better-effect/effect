/**
 * The key-value port that a shared store fits, such as a `Map` or a Keyv instance.
 * @see https://better-effect.dev/api/core/KeyValueStore
 */
export interface KeyValueStore<V = unknown> {
  readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
  readonly set: (key: string, value: V, ttl?: number) => unknown;
  readonly delete: (key: string) => unknown;
}
