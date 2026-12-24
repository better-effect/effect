import { isArray, isNonNegativeInteger, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from './model.ts';

export const SCHEMA_KEYWORDS: readonly string[] = Object.freeze([
  'type',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'pattern',
  'maxLength',
  'maxItems',
  'oneOf',
  '$ref',
  '$defs',
  'format',
  '$schema',
  '$id',
  'title',
  'description',
]);

export const DEFS_PREFIX = '#/$defs/';

interface Frame {
  readonly root: UnknownRecord;
  readonly problems: string[];
}

type KeywordCheck = (frame: Frame, schema: UnknownRecord, value: unknown, pointer: string) => void;

export function frozenSchema(value: JSONValue): JSONValue {
  if (Array.isArray(value)) return Object.freeze(value.map(frozenSchema));
  if (typeof value === 'object' && value !== null) {
    return Object.freeze(
      Object.fromEntries(Object.entries(value).map(([key, item]) => [key, frozenSchema(item)])),
    );
  }
  return value;
}

function typeMatches(name: unknown, value: unknown): boolean {
  switch (name) {
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'object':
      return isRecord(value);
    case 'array':
      return isArray(value);
    default:
      return false;
  }
}

function typeNames(expected: unknown): readonly unknown[] {
  return isArray(expected) ? expected : [expected];
}

function describeValue(value: unknown): string {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

const checkType: KeywordCheck = (frame, schema, value, pointer) => {
  const names = typeNames(schema['type']);
  if (!names.some((name) => typeMatches(name, value))) {
    frame.problems.push(`${pointer}: expected type ${names.map(String).join(' or ')}`);
  }
};

const checkRequired: KeywordCheck = (frame, schema, value, pointer) => {
  const names = schema['required'];
  if (!isRecord(value) || !isArray(names)) return;
  for (const name of names) {
    if (isString(name) && !Object.hasOwn(value, name)) {
      frame.problems.push(`${pointer}: missing required property ${name}`);
    }
  }
};

const checkProperties: KeywordCheck = (frame, schema, value, pointer) => {
  const properties = schema['properties'];
  if (!isRecord(value) || !isRecord(properties)) return;
  for (const [name, sub] of Object.entries(properties)) {
    if (Object.hasOwn(value, name)) visit(frame, sub, value[name], `${pointer}/${name}`);
  }
};

const checkAdditional: KeywordCheck = (frame, schema, value, pointer) => {
  if (schema['additionalProperties'] !== false || !isRecord(value)) return;
  const known = isRecord(schema['properties']) ? schema['properties'] : {};
  for (const name of Object.keys(value)) {
    if (!Object.hasOwn(known, name)) frame.problems.push(`${pointer}/${name}: unknown property`);
  }
};

const checkItems: KeywordCheck = (frame, schema, value, pointer) => {
  if (!isArray(value)) return;
  for (const [index, item] of value.entries()) {
    visit(frame, schema['items'], item, `${pointer}/${String(index)}`);
  }
};

const checkEnum: KeywordCheck = (frame, schema, value, pointer) => {
  const allowed = schema['enum'];
  if (isArray(allowed) && !allowed.some((item) => Object.is(item, value))) {
    frame.problems.push(
      `${pointer}: ${describeValue(value)} is not one of ${describeValue(allowed)}`,
    );
  }
};

const checkConst: KeywordCheck = (frame, schema, value, pointer) => {
  if (!Object.is(schema['const'], value)) {
    frame.problems.push(`${pointer}: expected ${describeValue(schema['const'])}`);
  }
};

const checkPattern: KeywordCheck = (frame, schema, value, pointer) => {
  const pattern = schema['pattern'];
  if (isString(pattern) && isString(value) && !new RegExp(pattern, 'u').test(value)) {
    frame.problems.push(`${pointer}: does not match the pattern ${pattern}`);
  }
};

const checkMaxLength: KeywordCheck = (frame, schema, value, pointer) => {
  const limit = schema['maxLength'];
  if (isNonNegativeInteger(limit) && isString(value) && value.length > limit) {
    frame.problems.push(`${pointer}: longer than ${String(limit)} characters`);
  }
};

const checkMaxItems: KeywordCheck = (frame, schema, value, pointer) => {
  const limit = schema['maxItems'];
  if (isNonNegativeInteger(limit) && isArray(value) && value.length > limit) {
    frame.problems.push(`${pointer}: more than ${String(limit)} items`);
  }
};

const checkOneOf: KeywordCheck = (frame, schema, value, pointer) => {
  const alternatives = schema['oneOf'];
  if (!isArray(alternatives)) return;
  const matches = alternatives.filter((alternative) => {
    const inner: Frame = { root: frame.root, problems: [] };
    visit(inner, alternative, value, pointer);
    return inner.problems.length === 0;
  }).length;
  if (matches !== 1) {
    frame.problems.push(
      `${pointer}: matches ${String(matches)} of ${String(alternatives.length)} alternatives of oneOf, expected exactly 1`,
    );
  }
};

const checkRef: KeywordCheck = (frame, schema, value, pointer) => {
  const ref = schema['$ref'];
  const defs = frame.root['$defs'];
  if (!isString(ref) || !ref.startsWith(DEFS_PREFIX) || !isRecord(defs)) {
    frame.problems.push(`${pointer}: cannot resolve $ref ${String(ref)}`);
    return;
  }
  const target = defs[ref.slice(DEFS_PREFIX.length)];
  if (target === undefined) frame.problems.push(`${pointer}: cannot resolve $ref ${ref}`);
  else visit(frame, target, value, pointer);
};

const noCheck: KeywordCheck = () => undefined;

const CHECKS: Readonly<Record<string, KeywordCheck>> = Object.freeze({
  type: checkType,
  required: checkRequired,
  properties: checkProperties,
  additionalProperties: checkAdditional,
  items: checkItems,
  enum: checkEnum,
  const: checkConst,
  pattern: checkPattern,
  maxLength: checkMaxLength,
  maxItems: checkMaxItems,
  oneOf: checkOneOf,
  $ref: checkRef,
});

function visit(frame: Frame, schema: unknown, value: unknown, pointer: string): void {
  if (!isRecord(schema)) {
    frame.problems.push(`${pointer}: the schema is not an object`);
    return;
  }
  for (const keyword of Object.keys(schema)) {
    if (!SCHEMA_KEYWORDS.includes(keyword)) {
      frame.problems.push(`${pointer}: unknown keyword ${keyword}`);
    }
    const check = Object.hasOwn(CHECKS, keyword) ? CHECKS[keyword] : undefined;
    (check ?? noCheck)(frame, schema, value, pointer);
  }
}

export function checkSchema(schema: JSONValue, value: unknown): readonly string[] {
  const frame: Frame = { root: isRecord(schema) ? schema : {}, problems: [] };
  visit(frame, schema, value, '#');
  return frame.problems;
}
