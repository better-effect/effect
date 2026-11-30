// jsonSchema: read the Standard JSON Schema interface.
import type {
  JsonSchemaDocument,
  JsonSchemaOptions,
  JsonSchemaTarget,
  StandardJsonSchema,
} from "./types.ts";

const DIALECTS: Readonly<Record<JsonSchemaTarget, string>> = {
  "draft-2020-12": "https://json-schema.org/draft/2020-12/schema",
  "draft-07": "http://json-schema.org/draft-07/schema#",
};

const DROPPED = Symbol("dropped");

// A fresh JSON-safe copy: functions, undefined, symbols, bigints, non-finite numbers and cycles are dropped.
function jsonSafe(value: unknown, ancestors: readonly object[]): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number")
    return Number.isFinite(value) ? value : DROPPED;
  if (typeof value !== "object" || ancestors.includes(value)) return DROPPED;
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

export function jsonSchema(
  schema: StandardJsonSchema,
  options: JsonSchemaOptions = {},
): JsonSchemaDocument {
  const target = options.target ?? "draft-2020-12";
  if (!Object.hasOwn(DIALECTS, target)) {
    throw new TypeError(`jsonSchema: unsupported target '${String(target)}'`);
  }
  const standard = schema["~standard"];
  const convert: unknown = standard.jsonSchema?.input;
  if (typeof convert !== "function") {
    throw new TypeError(
      `jsonSchema: the '${standard.vendor}' validator does not implement Standard JSON Schema`,
    );
  }
  let raw: unknown;
  try {
    raw = convert({ target });
  } catch (error) {
    if (options.strict === true) throw error;
    raw = {};
  }
  const copy = jsonSafe(raw, []);
  const body =
    typeof copy === "object" && copy !== null && !Array.isArray(copy)
      ? copy
      : {};
  return { $schema: DIALECTS[target], ...body };
}
