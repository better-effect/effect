/**
 * The key-value port that a `memo` store fits, such as a `Map` or a Keyv instance.
 * @see https://better-effect.dev/api/cache/KeyValueStore
 */
export interface KeyValueStore<V = unknown> {
  readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
  readonly set: (key: string, value: V, ttl?: number) => unknown;
  readonly delete: (key: string) => unknown;
}

/**
 * The structural Standard Schema v1 validator that checks what a store gives back.
 * @see https://better-effect.dev/api/cache/StandardSchemaLike
 */
export interface StandardSchemaLike<Out> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) =>
      | { readonly value: Out; readonly issues?: undefined }
      | { readonly issues: readonly unknown[] }
      | Promise<
          | { readonly value: Out; readonly issues?: undefined }
          | { readonly issues: readonly unknown[] }
        >;
    readonly types?: { readonly input: unknown; readonly output: Out } | undefined;
  };
}

/**
 * One outcome that `memo` writes to a persistent store, with the time when it expires.
 * @see https://better-effect.dev/api/cache/StoredEntry
 */
export type StoredEntry =
  | { readonly kind: 'ok'; readonly value: unknown; readonly expiresAt: number | null }
  | { readonly kind: 'failure'; readonly error: unknown; readonly expiresAt: number | null };

/**
 * The store, namespace and validators of the persistent tier of `memo`.
 * @see https://better-effect.dev/api/cache/MemoPersistOptions
 */
export interface MemoPersistOptions<A, E> {
  readonly store: KeyValueStore<StoredEntry>;
  readonly namespace: string;
  readonly value: StandardSchemaLike<A>;
  readonly failure?: StandardSchemaLike<E>;
}
