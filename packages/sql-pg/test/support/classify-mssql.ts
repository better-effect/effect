import { expect } from '@rstest/core';
import { ConstraintViolation, UniqueViolation, toDatabaseFailure } from '../../src/index.ts';
import type { ClassifyOptions, DatabaseFailure } from '../../src/index.ts';

type Fields = Readonly<Record<string, unknown>>;
export type Values = Readonly<Record<string, readonly unknown[]>>;

export interface Expected {
  readonly name: string;
  readonly code?: string | undefined;
  readonly constraint?: string | undefined;
  readonly kind?: string | undefined;
}

export interface Row {
  readonly id: string;
  readonly label: string;
  readonly thrown: object;
  readonly expected: Expected;
}

export const TIMEOUT = 'DatabaseTimeout';
export const CONNECTION = 'ConnectionFailed';
export const OTHER = 'DatabaseError';

export function driverError(className: string, fields: Fields): Error {
  const made = Object.defineProperty(() => undefined, 'name', { value: className });
  const parent = Object.defineProperty(new Error(className), 'constructor', { value: made });
  const thrown = Object.assign(new Error(className), fields);
  Reflect.setPrototypeOf(thrown, parent);
  return thrown;
}

export function client(
  id: string,
  className: string,
  fields: Fields & { readonly code: string },
  expected: Expected,
): Row {
  return {
    id,
    label: `a ${className} with ${JSON.stringify(fields)}`,
    thrown: driverError(className, fields),
    expected: { code: fields.code, ...expected },
  };
}

export function describedOf(failure: DatabaseFailure): Expected {
  const named = failure instanceof UniqueViolation || failure instanceof ConstraintViolation;
  return {
    name: failure.name,
    code: failure.code,
    constraint: named ? failure.constraint : undefined,
    kind: failure instanceof ConstraintViolation ? failure.kind : undefined,
  };
}

export function expectRow(row: Row, options?: ClassifyOptions): void {
  const failure = toDatabaseFailure(row.thrown, options);
  expect(describedOf(failure)).toEqual(row.expected);
  expect(failure.cause).toBe(row.thrown);
}

export function changing(values: Values): {
  readonly thrown: object;
  readonly reads: Map<string, number>;
} {
  const reads = new Map<string, number>();
  const getOwnPropertyDescriptor = (_target: object, key: string | symbol) => {
    const field = String(key);
    const read = reads.get(field) ?? 0;
    reads.set(field, read + 1);
    const given = values[field];
    return given === undefined ? undefined : { configurable: true, value: given[read] };
  };
  return { thrown: new Proxy({}, { getOwnPropertyDescriptor }), reads };
}
