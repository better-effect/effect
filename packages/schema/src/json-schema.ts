// jsonSchema: read the Standard JSON Schema interface.
import type {
  JsonSchemaDocument,
  JsonSchemaOptions,
  JsonSchemaTarget,
  StandardJsonSchema,
} from './types.ts';

const DIALECTS: Readonly<Record<JsonSchemaTarget, string>> = {
  'draft-2020-12': 'https://json-schema.org/draft/2020-12/schema',
  'draft-07': 'http://json-schema.org/draft-07/schema#',
};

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

// A fresh JSON-safe copy: functions, undefined, symbols, bigints, non-finite numbers and cycles are dropped.
function jsonSafe(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value !== 'object' || value === null) return copyScalar(value);
  return ancestors.includes(value) ? DROPPED : copyContainer(value, ancestors);
}

// Read at run time: a validator typed as having the interface may still lack it (zod/mini does).
function converterOf(schema: StandardJsonSchema): Convert {
  const standard = schema['~standard'];
  const part: unknown = Reflect.get(standard, 'jsonSchema');
  const convert: unknown =
    typeof part === 'object' && part !== null ? Reflect.get(part, 'input') : undefined;
  if (typeof convert !== 'function') {
    throw new TypeError(
      `jsonSchema: the '${standard.vendor}' validator does not implement Standard JSON Schema`,
    );
  }
  return (options) => Reflect.apply(convert, part, [options]) as unknown;
}

export function jsonSchema(
  schema: StandardJsonSchema,
  options: JsonSchemaOptions = {},
): JsonSchemaDocument {
  const target = options.target ?? 'draft-2020-12';
  if (!Object.hasOwn(DIALECTS, target)) {
    throw new TypeError(`jsonSchema: unsupported target '${target}'`);
  }
  const convert = converterOf(schema);
  let raw: unknown;
  try {
    raw = convert({ target });
  } catch (error) {
    if (options.strict === true) throw error;
    raw = {};
  }
  const copy = jsonSafe(raw, []);
  const body = typeof copy === 'object' && copy !== null && !Array.isArray(copy) ? copy : {};
  return { $schema: DIALECTS[target], ...body };
}
