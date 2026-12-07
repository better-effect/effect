export interface RenamedApi {
  readonly module: string;
  readonly from: string;
  readonly to: string;
  readonly kind: 'value' | 'type';
  readonly decision: string;
}

export const RENAMED_API: readonly RenamedApi[] = Object.freeze([
  Object.freeze({
    module: '@better-effect/core',
    from: 'Tagged',
    to: 'NamedError',
    kind: 'value',
    decision: 'DL-123',
  }),
  Object.freeze({
    module: '@better-effect/core',
    from: 'TaggedError',
    to: 'NamedError',
    kind: 'type',
    decision: 'DL-123',
  }),
  Object.freeze({
    module: '@better-effect/core',
    from: 'TaggedConstructor',
    to: 'NamedErrorConstructor',
    kind: 'type',
    decision: 'DL-123',
  }),
  Object.freeze({
    module: '@better-effect/core',
    from: 'Timeout',
    to: 'TimeoutLimitError',
    kind: 'value',
    decision: 'DL-114',
  }),
]);
