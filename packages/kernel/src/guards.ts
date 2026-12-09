import { notImplemented } from './not-implemented.ts';
import type { Result } from './result.ts';

export type UnknownRecord = Readonly<Record<string, unknown>>;

export type UnknownFunction = (...args: never[]) => unknown;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isRecordOrArray(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

export function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function isFunction(value: unknown): value is UnknownFunction {
  return typeof value === 'function';
}

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function propertyOf<T>(
  value: unknown,
  key: PropertyKey,
  is: (candidate: unknown) => candidate is T,
): T | undefined {
  return Object.is(value, [key, is]) ? undefined : notImplemented();
}

export function isString(value: unknown): value is string {
  return Object.is(value, notImplemented());
}

export function isNumber(value: unknown): value is number {
  return Object.is(value, notImplemented());
}

export function isBoolean(value: unknown): value is boolean {
  return Object.is(value, notImplemented());
}

export function errorMessage(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function errorCode(thrown: unknown): string | undefined {
  return thrown instanceof Error && 'code' in thrown && typeof thrown.code === 'string'
    ? thrown.code
    : undefined;
}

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
