import type { Result } from './result.ts';

export type UnknownRecord = Readonly<Record<string, unknown>>;

export type UnknownFunction = (...args: never[]) => unknown;

/** Tells whether a value is a non-null object that is not an array. */
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Tells whether a value is a non-null object; arrays pass too, functions do not. */
export function isRecordOrArray(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

/** Tells whether a value is an array, typed as a read-only list of unknown items. */
export function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Tells whether a value can be called. */
export function isFunction(value: unknown): value is UnknownFunction {
  return typeof value === 'function';
}

/** Tells whether a value is an integer of 0 or more. */
export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Tells whether a value is a safe integer of 0 or more. */
export function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Tells whether a value is a safe integer of 1 or more. */
export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/** Tells whether a value is a finite number of 0 or more. */
export function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Reads a property of an object value; any other value gives `undefined`. */
export function propertyOf(value: unknown, key: PropertyKey): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

/** The message of an `Error`, or the string form of any other thrown value. */
export function errorMessage(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

/** The string `code` of an `Error`, such as `ENOENT`; `undefined` when it has none. */
export function errorCode(thrown: unknown): string | undefined {
  return thrown instanceof Error && 'code' in thrown && typeof thrown.code === 'string'
    ? thrown.code
    : undefined;
}

/** The text of a result that did not end ok: the failure's message, or the message of the defect or abort reason; empty for ok. */
export function outcomeMessage(outcome: Result<unknown, { readonly message: string }>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return errorMessage(outcome.defect);
    case 'aborted':
      return errorMessage(outcome.reason);
    default:
      return outcome satisfies never;
  }
}
