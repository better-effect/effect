import { frozenSchema } from './json-schema.ts';
import type { JSONValue } from './model.ts';

export type Shape = Readonly<Record<string, JSONValue>>;

export function text(): JSONValue {
  return { type: 'string' };
}

export function whole(): JSONValue {
  return { type: 'integer' };
}

export function flag(): JSONValue {
  return { type: 'boolean' };
}

export function orNull(type: 'string' | 'integer' | 'array' | 'object'): JSONValue {
  return { type: [type, 'null'] };
}

export function listOf(items: JSONValue): JSONValue {
  return { type: 'array', items };
}

export function choice(values: readonly (string | null)[]): JSONValue {
  return { enum: [...values] };
}

export function only(value: string | number): JSONValue {
  return { const: value };
}

export function record(
  shape: Shape,
  optional: readonly string[] = [],
  nullable = false,
): JSONValue {
  return {
    type: nullable ? ['object', 'null'] : 'object',
    additionalProperties: false,
    required: Object.keys(shape).filter((name) => !optional.includes(name)),
    properties: { ...shape },
  };
}

export function orNullRecord(shape: Shape): JSONValue {
  return record(shape, [], true);
}

export function schemaOf(value: JSONValue): JSONValue {
  return frozenSchema(value);
}
