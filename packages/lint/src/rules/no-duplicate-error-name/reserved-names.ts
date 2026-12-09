/** Owner reported as `other` for a name the platform gives to its own errors. */
export const PLATFORM_OWNER = 'platform';

/** Owner reported as `other` for a name a core error already carries. */
export const CORE_OWNER = '@better-effect/core';

/** Which platform names `no-duplicate-error-name` reserves: the standard error list, or every platform error name. */
export type DuplicateErrorNamePlatformNames = 'errors' | 'all';

/** The standard error classes a `NamedError` tag must not take. */
export const PLATFORM_ERROR_CLASS_NAMES: readonly string[] = Object.freeze([
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'AggregateError',
]);

/** The names of the reasons an aborted or timed-out signal carries. */
export const SIGNAL_REASON_NAMES: readonly string[] = Object.freeze(['AbortError', 'TimeoutError']);

/** The names of core's own errors. */
export const CORE_FAILURE_NAMES: readonly string[] = Object.freeze([
  'TimeoutLimitError',
  'AbandonedWork',
]);

/** Global error classes beyond the standard list. */
export const GLOBAL_ERROR_CLASS_NAMES: readonly string[] = Object.freeze([
  'SuppressedError',
  'DOMException',
]);

/** The `DOMException` names of the Web IDL "Error names" table, deprecated ones included. */
export const DOM_EXCEPTION_NAMES: readonly string[] = Object.freeze([
  'IndexSizeError',
  'HierarchyRequestError',
  'WrongDocumentError',
  'InvalidCharacterError',
  'NoModificationAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'InUseAttributeError',
  'InvalidStateError',
  'SyntaxError',
  'InvalidModificationError',
  'NamespaceError',
  'InvalidAccessError',
  'TypeMismatchError',
  'SecurityError',
  'NetworkError',
  'AbortError',
  'URLMismatchError',
  'QuotaExceededError',
  'TimeoutError',
  'InvalidNodeTypeError',
  'DataCloneError',
  'EncodingError',
  'NotReadableError',
  'UnknownError',
  'ConstraintError',
  'DataError',
  'TransactionInactiveError',
  'ReadOnlyError',
  'VersionError',
  'OperationError',
  'NotAllowedError',
  'OptOutError',
]);

/** Interfaces that derive from `DOMException` in the W3C WebRef IDL, beyond the Web IDL table. */
export const DOM_EXCEPTION_DERIVED_NAMES: readonly string[] = Object.freeze([
  'OverconstrainedError',
  'RTCError',
  'WebTransportError',
  'GPUPipelineError',
  'IdentityCredentialError',
]);

/** The error classes of the `WebAssembly` namespace. */
export const WEBASSEMBLY_ERROR_NAMES: readonly string[] = Object.freeze([
  'CompileError',
  'LinkError',
  'RuntimeError',
]);

function ownedBy(owner: string, names: readonly string[]): readonly (readonly [string, string])[] {
  return names.map((name): readonly [string, string] => [name, owner]);
}

function narrowEntries(): readonly (readonly [string, string])[] {
  return [
    ...ownedBy(PLATFORM_OWNER, PLATFORM_ERROR_CLASS_NAMES),
    ...ownedBy(PLATFORM_OWNER, SIGNAL_REASON_NAMES),
    ...ownedBy(CORE_OWNER, CORE_FAILURE_NAMES),
  ];
}

/**
 * Names that a `NamedError` failure must not take (H7: the tag is the `name`, the field every `Error` has).
 * The standard error classes, the names of the reasons an aborted or timed-out signal carries, and the
 * names of core's own errors. Exact, case-sensitive match; value = owner reported as `other`.
 */
export const RESERVED_FAILURE_NAMES: ReadonlyMap<string, string> = new Map<string, string>(
  narrowEntries(),
);

/** `RESERVED_FAILURE_NAMES` plus every other name a platform error carries (DL-144). */
export const ALL_RESERVED_FAILURE_NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ...narrowEntries(),
  ...ownedBy(PLATFORM_OWNER, [
    ...GLOBAL_ERROR_CLASS_NAMES,
    ...DOM_EXCEPTION_NAMES,
    ...DOM_EXCEPTION_DERIVED_NAMES,
    ...WEBASSEMBLY_ERROR_NAMES,
  ]),
]);
