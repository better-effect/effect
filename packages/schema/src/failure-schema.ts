import { panic } from '@better-effect/core';
import type { NamedError } from '@better-effect/kernel';
import type { StandardSchema } from './types.ts';

/**
 * An error class accepted by `failureSchema`.
 * @see https://better-effect.dev/api/schema/WireErrorClass
 */
export type WireErrorClass = {
  readonly prototype: NamedError<string>;
  new (fields: never): NamedError<string>;
};

/**
 * A named error class and the schema for its fields.
 * @see https://better-effect.dev/api/schema/FailureCase
 */
export type FailureCase = readonly [WireErrorClass, StandardSchema<unknown, unknown>];

/**
 * A schema that decodes the JSON form of one of the given named errors.
 * @see https://better-effect.dev/api/schema/FailureSchema
 */
export type FailureSchema<E> = StandardSchema<unknown, E>;

/**
 * Builds a schema that decodes the JSON forms of the given named error classes.
 * @see https://better-effect.dev/api/schema/failureSchema
 */
export const failureSchema: <const Cases extends readonly FailureCase[]>(
  ...cases: Cases
) => FailureSchema<InstanceType<Cases[number][0]>> = Object.freeze(
  panic.bind(undefined, 'not implemented'),
);
