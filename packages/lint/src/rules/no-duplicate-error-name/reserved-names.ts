/** Owner reported as `other` for a name the platform gives to its own errors. */
export const PLATFORM_OWNER = 'platform';

/** Owner reported as `other` for a name a core error already carries. */
export const CORE_OWNER = '@better-effect/core';

/**
 * Names that a `NamedError` failure must not take (H7: the tag is the `name`, the field every `Error` has).
 * The standard error classes, the names of the reasons an aborted or timed-out signal carries, and the
 * names of core's own errors. Exact, case-sensitive match; value = owner reported as `other`.
 */
export const RESERVED_FAILURE_NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ['Error', PLATFORM_OWNER],
  ['EvalError', PLATFORM_OWNER],
  ['RangeError', PLATFORM_OWNER],
  ['ReferenceError', PLATFORM_OWNER],
  ['SyntaxError', PLATFORM_OWNER],
  ['TypeError', PLATFORM_OWNER],
  ['URIError', PLATFORM_OWNER],
  ['AggregateError', PLATFORM_OWNER],
  ['AbortError', PLATFORM_OWNER],
  ['TimeoutError', PLATFORM_OWNER],
  ['TimeoutLimitError', CORE_OWNER],
  ['AbandonedWork', CORE_OWNER],
]);
