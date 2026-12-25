import { panic, settleSync } from '@better-effect/core';
import type {
  JSONSchemaDocument,
  JSONSchemaOptions,
  JSONSchemaTarget,
  StandardJSONSchema,
} from './types.ts';

const DIALECTS: Readonly<Record<JSONSchemaTarget, string>> = Object.freeze({
  'draft-2020-12': 'https://json-schema.org/draft/2020-12/schema',
  'draft-07': 'http://json-schema.org/draft-07/schema#',
});

const DROPPED = Symbol('dropped');

type Convert = (options: { readonly target: string }) => unknown;

function copyScalar(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  return typeof value === 'number' && Number.isFinite(value) ? value : DROPPED;
}

function copyContainer(value: object, ancestors: readonly object[]): unknown {
  const path = [...ancestors, value];
  if (Array.isArray(value)) {
    return value.map((item: unknown) => {
      const copy = jsonSafe(item, path);
      return copy === DROPPED ? null : copy;
    });
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const copy = jsonSafe(Reflect.get(value, key), path);
    if (copy !== DROPPED) out[key] = copy;
  }
  return out;
}

function jsonSafe(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value !== 'object' || value === null) return copyScalar(value);
  return ancestors.includes(value) ? DROPPED : copyContainer(value, ancestors);
}

function converterOf(schema: StandardJSONSchema): Convert {
  const standard = schema['~standard'];
  const part: unknown = Reflect.get(standard, 'jsonSchema');
  const convert: unknown =
    typeof part === 'object' && part !== null ? Reflect.get(part, 'input') : undefined;
  if (typeof convert !== 'function') {
    return panic(
      new TypeError(
        `jsonSchema: the '${standard.vendor}' validator does not implement Standard JSON Schema`,
      ),
    );
  }
  return (options): unknown => Reflect.apply(convert, part, [options]);
}

function lenient(convert: Convert, target: string): unknown {
  const read = settleSync(() => convert({ target }));
  return read.kind === 'ok' ? read.value : {};
}

/**
 * Gives the JSON Schema document of the input side of a schema.
 * @see https://better-effect.dev/api/schema/jsonSchema
 */
export function jsonSchema(
  schema: StandardJSONSchema,
  options: JSONSchemaOptions = {},
): JSONSchemaDocument {
  const target = options.target ?? 'draft-2020-12';
  if (!Object.hasOwn(DIALECTS, target)) {
    return panic(new TypeError(`jsonSchema: unsupported target '${target}'`));
  }
  const convert = converterOf(schema);
  const raw = options.strict === true ? convert({ target }) : lenient(convert, target);
  const copy = jsonSafe(raw, []);
  const body = typeof copy === 'object' && copy !== null && !Array.isArray(copy) ? copy : {};
  return { $schema: DIALECTS[target], ...body };
}
