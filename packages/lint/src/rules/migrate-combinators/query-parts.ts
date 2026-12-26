import type { NodeRecord } from '../../kit/ast.ts';
import { entityPath, identifierName, isRecord, nameOrValueOf, nodesOf } from '../../kit/ast.ts';

export type Args = readonly NodeRecord[];

/**
 * The errors and deps of one call, written as the type texts of an op spec.
 * @see https://better-effect.dev/api/lint/CallSpec
 */
export interface CallSpec {
  readonly error: string;
  readonly deps: string | undefined;
}

export type CallSpecParts = CallSpec & { readonly deps: string };

export interface Query {
  readonly text: string;
  readonly error: string;
  readonly deps: string;
}

const DEP_GROUPS: ReadonlySet<string> = new Set([
  'TSUnionType',
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

const ERROR_GROUPS: ReadonlySet<string> = new Set([
  'TSConditionalType',
  'TSFunctionType',
  'TSConstructorType',
]);

export function typeQuery(text: string): Query {
  return { text, error: `ErrorOf<${text}>`, deps: `Deps<${text}>` };
}

export function opQuery(text: string, parts: CallSpecParts): Query {
  return { text, error: parts.error, deps: parts.deps };
}

export function opText(errors: string, deps: string): string {
  return `Op<unknown, ${errors}, ${deps}>`;
}

export function isMapMember(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['property']) === 'map'
  );
}

export function quoted(name: unknown): string | undefined {
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

export function literalKeyText(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return quoted(key['type'] === 'Identifier' ? key['name'] : key['value']);
}

export function providedKeys(node: NodeRecord): string | undefined {
  if (node['type'] !== 'ObjectExpression') {
    const path = entityPath(node);
    return path === undefined ? undefined : `keyof typeof ${path}`;
  }
  const keys: string[] = [];
  for (const property of nodesOf(node['properties'])) {
    const key = literalKeyText(property);
    if (key === undefined) return undefined;
    keys.push(key);
  }
  return keys.length === 0 ? 'never' : keys.join(' | ');
}

/**
 * Reads the source text of a syntax tree node.
 * @see https://better-effect.dev/api/lint/TextOf
 */
export type TextOf = (node: NodeRecord) => string;

const DEFAULT_ERROR = 'never';
const DEFAULT_DEPS = '{}';

function opCallee(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  return identifierName(callee['callee']) === 'op' ? callee : undefined;
}

function firstTypeArgument(callee: NodeRecord): NodeRecord | undefined {
  const typeArgs = callee['typeArguments'] ?? callee['typeParameters'];
  const params = isRecord(typeArgs) ? typeArgs['params'] : undefined;
  return Array.isArray(params) && isRecord(params[0]) ? params[0] : undefined;
}

const LEADING_OPERATOR = Object.freeze(/^[&|]/);

function groupedMember(name: string, typeNode: NodeRecord, text: TextOf): string {
  const raw = text(typeNode);
  const groups = name === 'deps' ? DEP_GROUPS : ERROR_GROUPS;
  const grouped = groups.has(String(typeNode['type'])) || LEADING_OPERATOR.test(raw);
  return grouped ? `(${raw})` : raw;
}

type MemberFate = 'ignore' | 'reject' | { readonly name: string; readonly value: string };

function memberFate(member: NodeRecord, text: TextOf): MemberFate {
  if (member['type'] !== 'TSPropertySignature' || member['computed'] === true) return 'reject';
  const name = nameOrValueOf(member['key']);
  if (name !== 'errors' && name !== 'deps') return 'ignore';
  if (member['optional'] === true) {
    return { name, value: name === 'errors' ? DEFAULT_ERROR : DEFAULT_DEPS };
  }
  const annotation = member['typeAnnotation'];
  const typeNode = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(typeNode) ? { name, value: groupedMember(name, typeNode, text) } : 'reject';
}

function literalParts(literal: NodeRecord, text: TextOf): CallSpecParts | undefined {
  if (literal['type'] !== 'TSTypeLiteral') return undefined;
  let error: string | undefined;
  let deps: string | undefined;
  for (const member of nodesOf(literal['members'])) {
    const fate = memberFate(member, text);
    if (fate === 'reject') return undefined;
    if (fate === 'ignore') continue;
    if (fate.name === 'errors') {
      if (error !== undefined) return undefined;
      error = fate.value;
    } else if (deps !== undefined) {
      return undefined;
    } else {
      deps = fate.value;
    }
  }
  return { error: error ?? DEFAULT_ERROR, deps: deps ?? DEFAULT_DEPS };
}

function legacyOpText(spec: string): string {
  return `ReturnType<ReturnType<typeof op<${spec}>>>`;
}

export function migratedOpQuery(call: NodeRecord, text: TextOf): Query | undefined {
  const callee = opCallee(call);
  if (callee === undefined) return undefined;
  const argument = firstTypeArgument(callee);
  const legacy = legacyOpText(argument === undefined ? DEFAULT_DEPS : text(argument));
  if (argument === undefined) return opQuery(legacy, { error: DEFAULT_ERROR, deps: DEFAULT_DEPS });
  const parts = literalParts(argument, text);
  return parts === undefined ? typeQuery(legacy) : opQuery(legacy, parts);
}
