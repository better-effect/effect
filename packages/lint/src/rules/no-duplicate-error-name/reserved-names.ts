export const PLATFORM_OWNER = 'platform';

export const CORE_OWNER = '@better-effect/core';

export type DuplicateErrorNamePlatformNames = 'errors' | 'all';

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

export const SIGNAL_REASON_NAMES: readonly string[] = Object.freeze(['AbortError', 'TimeoutError']);

export const CORE_FAILURE_NAMES: readonly string[] = Object.freeze([
  'TimeoutLimitError',
  'AbandonedWork',
]);

export const GLOBAL_ERROR_CLASS_NAMES: readonly string[] = Object.freeze([
  'SuppressedError',
  'DOMException',
]);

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

export const DOM_EXCEPTION_DERIVED_NAMES: readonly string[] = Object.freeze([
  'OverconstrainedError',
  'RTCError',
  'WebTransportError',
  'GPUPipelineError',
  'IdentityCredentialError',
]);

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

export const RESERVED_FAILURE_NAMES: ReadonlyMap<string, string> = new Map<string, string>(
  narrowEntries(),
);

export const ALL_RESERVED_FAILURE_NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ...narrowEntries(),
  ...ownedBy(PLATFORM_OWNER, [
    ...GLOBAL_ERROR_CLASS_NAMES,
    ...DOM_EXCEPTION_NAMES,
    ...DOM_EXCEPTION_DERIVED_NAMES,
    ...WEBASSEMBLY_ERROR_NAMES,
  ]),
]);
