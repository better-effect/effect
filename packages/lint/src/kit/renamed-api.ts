/** One renamed public name: the table that `no-renamed-api` reads. A later rename is one more row. */
export interface RenamedApi {
  /** Package the old name is imported from. */
  readonly module: string;
  readonly from: string;
  readonly to: string;
  /** `value` renames an export that exists at runtime, `type` one that exists only in types. */
  readonly kind: 'value' | 'type';
  /** The decision (D1 id) that renamed it. */
  readonly decision: string;
}

/** Renames of the public API, in the order they were decided. */
export const RENAMED_API: readonly RenamedApi[] = [
  {
    module: '@better-effect/core',
    from: 'Tagged',
    to: 'NamedError',
    kind: 'value',
    decision: 'DL-123',
  },
  {
    module: '@better-effect/core',
    from: 'TaggedError',
    to: 'NamedError',
    kind: 'type',
    decision: 'DL-123',
  },
  {
    module: '@better-effect/core',
    from: 'TaggedConstructor',
    to: 'NamedErrorConstructor',
    kind: 'type',
    decision: 'DL-123',
  },
  {
    module: '@better-effect/core',
    from: 'Timeout',
    to: 'TimeoutLimitError',
    kind: 'value',
    decision: 'DL-114',
  },
];
