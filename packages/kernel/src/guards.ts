/* eslint-disable @typescript-eslint/no-unused-vars -- RED stubs: a type predicate names its parameter; GREEN removes this line */
import { notImplemented } from './not-implemented.ts';

export type UnknownRecord = Readonly<Record<string, unknown>>;

export type UnknownFunction = (...args: never[]) => unknown;

/** Tells whether a value is a non-null object that is not an array. */
export function isRecord(_value: unknown): _value is UnknownRecord {
  return notImplemented();
}

/** Tells whether a value is an array, typed as a read-only list of unknown items. */
export function isArray(_value: unknown): _value is readonly unknown[] {
  return notImplemented();
}

/** Tells whether a value can be called. */
export function isFunction(_value: unknown): _value is UnknownFunction {
  return notImplemented();
}

/** Tells whether a value is an integer of 0 or more. */
export function isNonNegativeInteger(_value: unknown): _value is number {
  return notImplemented();
}

/** Tells whether a value is a safe integer of 0 or more. */
export function isNonNegativeSafeInteger(_value: unknown): _value is number {
  return notImplemented();
}

/** Tells whether a value is a safe integer of 1 or more. */
export function isPositiveSafeInteger(_value: unknown): _value is number {
  return notImplemented();
}

/** Tells whether a value is a finite number of 0 or more. */
export function isNonNegativeFinite(_value: unknown): _value is number {
  return notImplemented();
}

/** Reads a property of an object value; any other value gives `undefined`. */
export const propertyOf: (value: unknown, key: PropertyKey) => unknown = notImplemented;

/** The message of an `Error`, or the string form of any other thrown value. */
export const errorMessage: (thrown: unknown) => string = notImplemented;

/** The string `code` of an `Error`, such as `ENOENT`; `undefined` when it has none. */
export const errorCode: (thrown: unknown) => string | undefined = notImplemented;
