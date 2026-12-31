import type { Context } from '@oxlint/plugins';
import { entityPath } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { keyName } from './failure-provenance.ts';
import { unwrapped } from './local-binding.ts';
import { resolvesToImport, scopeOf } from './imports.ts';
import { isModuleRoot } from './zod-imports.ts';

export type SchemaKind = 'length' | 'bound' | 'size' | 'unknown';

const LENGTH_CONSTRUCTORS: readonly string[] = Object.freeze([
  'string',
  'email',
  'guid',
  'uuid',
  'uuidv4',
  'uuidv6',
  'uuidv7',
  'url',
  'httpUrl',
  'emoji',
  'nanoid',
  'cuid',
  'cuid2',
  'ulid',
  'xid',
  'ksuid',
  'ipv4',
  'ipv6',
  'cidrv4',
  'cidrv6',
  'mac',
  'base64',
  'base64url',
  'e164',
  'creditCard',
  'iban',
  'jwt',
  'stringFormat',
  'hostname',
  'hex',
  'currencyCode',
  'array',
  'coerce.string',
  'iso.datetime',
  'iso.date',
  'iso.time',
  'iso.duration',
]);

const BOUND_CONSTRUCTORS: readonly string[] = Object.freeze([
  'number',
  'int',
  'float32',
  'float64',
  'int32',
  'uint32',
  'bigint',
  'int64',
  'uint64',
  'date',
  'coerce.number',
  'coerce.bigint',
  'coerce.date',
]);

const SIZE_CONSTRUCTORS: readonly string[] = Object.freeze(['set', 'map', 'file']);

const OTHER_CONSTRUCTORS: readonly string[] = Object.freeze([
  'boolean',
  'stringbool',
  'symbol',
  'undefined',
  'null',
  'any',
  'unknown',
  'never',
  'void',
  'nan',
  'templateLiteral',
  'literal',
  'enum',
  'nativeEnum',
  'record',
  'partialRecord',
  'looseRecord',
  'tuple',
  'object',
  'strictObject',
  'looseObject',
  'keyof',
  'extend',
  'safeExtend',
  'merge',
  'pick',
  'omit',
  'partial',
  'exactPartial',
  'required',
  'catchall',
  'union',
  'xor',
  'discriminatedUnion',
  'intersection',
  'optional',
  'exactOptional',
  'nullable',
  'nullish',
  'nonoptional',
  '_default',
  'prefault',
  'success',
  'catch',
  'transform',
  'pipe',
  'codec',
  'readonly',
  'lazy',
  'promise',
  'custom',
  'instanceof',
  'json',
  'coerce.boolean',
]);

const KIND_KEEPING_METHODS: readonly string[] = Object.freeze([
  'check',
  'clone',
  'brand',
  'register',
  'with',
  'min',
  'max',
  'refine',
]);

const KIND_WRAPPING_METHODS: readonly string[] = Object.freeze([
  'optional',
  'nullable',
  'default',
  'transform',
]);

function kindEntries(
  kind: SchemaKind,
  names: readonly string[],
): readonly (readonly [string, SchemaKind])[] {
  return names.map((name) => [name, kind] as const);
}

const CONSTRUCTOR_KINDS: ReadonlyMap<string, SchemaKind> = new Map([
  ...kindEntries('length', LENGTH_CONSTRUCTORS),
  ...kindEntries('bound', BOUND_CONSTRUCTORS),
  ...kindEntries('size', SIZE_CONSTRUCTORS),
  ...kindEntries('unknown', OTHER_CONSTRUCTORS),
]);

function constructorKindOf(
  context: Context,
  bindings: ReadonlyMap<string, string>,
  callee: NodeRecord,
): SchemaKind | undefined {
  const parts = entityPath(callee)?.split('.');
  if (parts === undefined) return undefined;
  const [root = '', ...rest] = parts;
  const imported = bindings.get(root);
  if (imported === undefined || !resolvesToImport(scopeOf(context, callee), root)) {
    return undefined;
  }
  const path = isModuleRoot(imported) ? rest : [imported, ...rest];
  return CONSTRUCTOR_KINDS.get(path.join('.'));
}

function continuationKindOf(
  context: Context,
  bindings: ReadonlyMap<string, string>,
  callee: NodeRecord,
): SchemaKind | undefined {
  const method = keyName(callee);
  if (callee['computed'] === true || method === undefined) return undefined;
  const receiver = miniSchemaKind(context, bindings, callee['object']);
  if (receiver === undefined) return undefined;
  if (KIND_KEEPING_METHODS.includes(method)) return receiver;
  return KIND_WRAPPING_METHODS.includes(method) ? 'unknown' : undefined;
}

export function miniSchemaKind(
  context: Context,
  bindings: ReadonlyMap<string, string>,
  node: unknown,
): SchemaKind | undefined {
  let call = unwrapped(node);
  if (call?.['type'] === 'ChainExpression') call = unwrapped(call['expression']);
  if (call?.['type'] !== 'CallExpression') {
    return undefined;
  }
  const callee = unwrapped(call['callee']);
  if (callee === undefined) return undefined;
  if (callee['type'] === 'MemberExpression') {
    const continued = continuationKindOf(context, bindings, callee);
    if (continued !== undefined) return continued;
  }
  return constructorKindOf(context, bindings, callee);
}
