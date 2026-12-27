import {
  asNode,
  childNodes,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { listOf } from '../../kit/node-guards.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;

export const TRANSFORM_MEMBERS: ReadonlySet<string> = new Set([
  'decodeTo',
  'encodeTo',
  'transform',
  'transformOrFail',
  'Class',
  'TaggedClass',
  'TaggedStruct',
  'brand',
]);

export const SYNC_DECODE_MEMBERS: ReadonlySet<string> = new Set([
  'decodeUnknownSync',
  'decodeSync',
]);

const SCHEMA_MODULES: ReadonlySet<string> = new Set(['Schema', 'SchemaIssue']);

export function nameOf(node: unknown): string | undefined {
  return isRecord(node) && typeof node['name'] === 'string' ? node['name'] : undefined;
}

export function schemaMember(
  node: unknown,
  bindings: Bindings,
  module: 'Schema' | 'SchemaIssue',
): string | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName') return undefined;
  const used = resolveEffectMember(asNode(node), bindings);
  return used?.module === module ? used.member : undefined;
}

function isRootedAtEffectSchema(start: NodeRecord, bindings: Bindings): boolean {
  let node: unknown = start;
  while (isRecord(node)) {
    const used =
      isRecord(node) && node['type'] === 'MemberExpression' ? resolveOf(node, bindings) : undefined;
    if (used !== undefined) return true;
    if (node['type'] === 'CallExpression') node = node['callee'];
    else if (node['type'] === 'MemberExpression') node = node['object'];
    else return node['type'] === 'Identifier' && node['name'] === 'z' && isMemberObject(node);
  }
  return false;
}

function resolveOf(node: NodeRecord, bindings: Bindings): string | undefined {
  const used = resolveEffectMember(asNode(node), bindings);
  return used !== undefined && SCHEMA_MODULES.has(used.module) ? used.member : undefined;
}

function isMemberObject(identifier: NodeRecord): boolean {
  const parent = parentOf(identifier);
  return parent?.['type'] === 'MemberExpression' && parent['object'] === identifier;
}

function initializerOf(statement: NodeRecord): readonly NodeRecord[] {
  const declaration =
    statement['type'] === 'ExportNamedDeclaration' && isRecord(statement['declaration'])
      ? statement['declaration']
      : statement;
  return declaration['type'] === 'VariableDeclaration' ? nodesOf(declaration['declarations']) : [];
}

export function schemaConsts(program: NodeRecord, bindings: Bindings): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of nodesOf(program['body'])) {
    for (const declarator of initializerOf(statement)) {
      const id = nameOf(declarator['id']);
      const init = declarator['init'];
      if (id !== undefined && isRecord(init) && isRootedAtEffectSchema(init, bindings))
        names.add(id);
    }
  }
  return names;
}

function isSchemaErrorType(annotation: unknown, bindings: Bindings): boolean {
  if (!isRecord(annotation)) return false;
  const inner = annotation['typeAnnotation'];
  return (
    isRecord(inner) &&
    inner['type'] === 'TSTypeReference' &&
    schemaMember(inner['typeName'], bindings, 'Schema') === 'SchemaError'
  );
}

function paramTypedAsSchemaError(param: unknown, name: string, bindings: Bindings): boolean {
  if (!isRecord(param)) return false;
  const target = param['type'] === 'AssignmentPattern' ? param['left'] : param;
  return (
    isRecord(target) &&
    target['type'] === 'Identifier' &&
    target['name'] === name &&
    isSchemaErrorType(target['typeAnnotation'], bindings)
  );
}

const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

export function isSchemaErrorParam(identifier: NodeRecord, bindings: Bindings): boolean {
  const name = nameOf(identifier);
  if (name === undefined) return false;
  let current = parentOf(identifier);
  while (current !== undefined) {
    const params = FUNCTIONS.has(String(current['type'])) ? current['params'] : undefined;
    if (
      Array.isArray(params) &&
      listOf(params).some((param) => paramTypedAsSchemaError(param, name, bindings))
    ) {
      return true;
    }
    current = parentOf(current);
  }
  return false;
}

export function containsTransform(node: NodeRecord, bindings: Bindings): boolean {
  const member = schemaMember(node, bindings, 'Schema');
  if (member !== undefined && TRANSFORM_MEMBERS.has(member)) return true;
  return childNodes(node).some((child) => containsTransform(child, bindings));
}

export function literalText(text: string, node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  if (stringTextOf(node) === undefined && node['type'] !== 'TemplateLiteral') return undefined;
  const [start, end] = rangeOf(node);
  return text.slice(start, end);
}

export function singleStringProperty(text: string, node: unknown, key: string): string | undefined {
  if (!isRecord(node) || node['type'] !== 'ObjectExpression') return undefined;
  const properties = nodesOf(node['properties']);
  const [only] = properties;
  if (properties.length !== 1 || only?.['type'] !== 'Property') return undefined;
  if (only['computed'] === true || nameOf(only['key']) !== key) return undefined;
  return literalText(text, only['value']);
}

export function isCheckArgument(call: NodeRecord): boolean {
  const parent = parentOf(call);
  const owner = parent === undefined ? undefined : parent['callee'];
  return (
    parent?.['type'] === 'CallExpression' &&
    isRecord(owner) &&
    nameOf(owner['property']) === 'check'
  );
}
