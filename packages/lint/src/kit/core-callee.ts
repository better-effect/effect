import type { Scope, SourceCode } from '@oxlint/plugins';
import { asRecord, isRecord, literalOf, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { aliasBase } from './emitted-names.ts';
import {
  FLOATING_RESULT_EXPORTS,
  contextAccessOf,
  coreNames,
  coreNamespaces,
  isAirlockCallback,
  isContextCallee,
  isOpBody,
  isOpBuild,
  opBodyAt,
} from './core-ops.ts';
import type { CoreNames, OpContextAccess } from './core-ops.ts';

export type CoreCallee = (callee: unknown) => string | undefined;

interface DefinitionOf {
  readonly type?: unknown;
  readonly node?: unknown;
  readonly name?: unknown;
}

export type ScopeVariable = Scope['variables'][number];

type ScopeNode = Parameters<SourceCode['getScope']>[0];

const isScopeNode = (node: NodeRecord): node is NodeRecord & ScopeNode =>
  typeof node['type'] === 'string';

const scopeOf = (sourceCode: SourceCode, node: NodeRecord): Scope | null =>
  isScopeNode(node) ? sourceCode.getScope(node) : null;

const firstDefinition = (variable: ScopeVariable): DefinitionOf | undefined => variable.defs[0];

const isImport = (variable: ScopeVariable): boolean =>
  firstDefinition(variable)?.type === 'ImportBinding';

function importedExport(
  sourceCode: SourceCode,
  node: NodeRecord,
  names: CoreNames,
): string | undefined {
  if (node['type'] !== 'Identifier') return undefined;
  const name = String(node['name']);
  const variable = visibleVariable(scopeOf(sourceCode, node), name);
  if (variable === undefined || !isImport(variable)) return undefined;
  return names.get(name);
}

export function visibleVariable(scope: Scope | null, name: string): ScopeVariable | undefined {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
    current = current.upper;
  }
  return undefined;
}

export function coreCalleeOf(sourceCode: SourceCode): CoreCallee {
  const names = coreNames(sourceCode.ast);
  const namespaces = coreNamespaces(sourceCode.ast);
  const scopeAt = (node: NodeRecord): Scope | null => scopeOf(sourceCode, node);
  const identifier = (callee: NodeRecord): string | undefined => {
    const name = String(callee['name']);
    const variable = visibleVariable(scopeAt(callee), name);
    if (variable === undefined) return aliasBase(name) ?? name;
    return isImport(variable) ? names.get(name) : undefined;
  };
  const member = (callee: NodeRecord): string | undefined => {
    const parts = namespaceMember(callee, namespaces);
    if (parts === undefined) return undefined;
    const variable = visibleVariable(scopeAt(callee), parts.namespace);
    return variable !== undefined && isImport(variable) ? parts.member : undefined;
  };
  return (callee) => {
    if (!isRecord(callee)) return undefined;
    return callee['type'] === 'Identifier' ? identifier(callee) : member(callee);
  };
}

function namespaceMember(
  callee: NodeRecord,
  namespaces: ReadonlySet<string>,
): { readonly namespace: string; readonly member: string } | undefined {
  const object = callee['object'];
  const property = callee['property'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (!isRecord(object) || object['type'] !== 'Identifier') return undefined;
  if (!namespaces.has(String(object['name']))) return undefined;
  if (!isRecord(property) || typeof property['name'] !== 'string') return undefined;
  return { namespace: String(object['name']), member: property['name'] };
}

export interface BoundOpContext {
  readonly fn: NodeRecord;
  readonly access: OpContextAccess;
}

function isCoreBuilder(sourceCode: SourceCode, fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  const factory = call?.['callee'];
  const root = isRecord(factory) ? factory['callee'] : undefined;
  return isRecord(root) && importedExport(sourceCode, root, names) === 'op';
}

export function isImportedOpBuild(
  sourceCode: SourceCode,
  node: NodeRecord,
  names: CoreNames,
): boolean {
  if (!isOpBuild(node, names)) return false;
  const factory = node['callee'];
  const root = isRecord(factory) ? factory['callee'] : undefined;
  return isRecord(root) && importedExport(sourceCode, root, names) !== undefined;
}

export function isImportedOpBody(
  sourceCode: SourceCode,
  fn: NodeRecord,
  names: CoreNames,
): boolean {
  return isOpBody(fn, names) && isCoreBuilder(sourceCode, fn, names);
}

function initializedWithAirlock(
  sourceCode: SourceCode,
  callee: NodeRecord,
  names: CoreNames,
): boolean {
  const variable = visibleVariable(scopeOf(sourceCode, callee), String(callee['name']));
  const declarator = variable === undefined ? undefined : firstDefinition(variable);
  if (declarator?.type !== 'Variable' || !isRecord(declarator.node)) return false;
  const init = declarator.node['init'];
  if (!isRecord(init) || init['type'] !== 'CallExpression') return false;
  const root = init['callee'];
  return isRecord(root) && importedExport(sourceCode, root, names) === 'airlock';
}

function resolvesToAirlock(sourceCode: SourceCode, callee: NodeRecord, names: CoreNames): boolean {
  if (callee['type'] === 'CallExpression') {
    const root = callee['callee'];
    return isRecord(root) && importedExport(sourceCode, root, names) === 'airlock';
  }
  return callee['type'] === 'Identifier' && initializedWithAirlock(sourceCode, callee, names);
}

export function isImportedAirlockCallback(
  sourceCode: SourceCode,
  fn: NodeRecord,
  names: CoreNames,
  wrappers: ReadonlySet<string>,
): boolean {
  if (!isAirlockCallback(fn, names, wrappers)) return false;
  const callee = parentOf(fn)?.['callee'];
  return isRecord(callee) && resolvesToAirlock(sourceCode, callee, names);
}

function isOwnParameter(
  sourceCode: SourceCode,
  node: NodeRecord,
  name: string,
  fn: NodeRecord,
): boolean {
  const variable = visibleVariable(scopeOf(sourceCode, node), name);
  const definition = variable === undefined ? undefined : firstDefinition(variable);
  if (definition?.type !== 'Parameter' || !isRecord(definition.node)) return false;
  const [start, end] = rangeOf(definition.node);
  const [fnStart, fnEnd] = rangeOf(fn);
  return start === fnStart && end === fnEnd;
}

export function boundOpContext(
  sourceCode: SourceCode,
  node: NodeRecord,
  names: CoreNames,
): BoundOpContext | undefined {
  const fn = opBodyAt(node, names);
  if (fn === undefined || !isCoreBuilder(sourceCode, fn, names)) return undefined;
  const access = contextAccessOf(fn);
  if (access === undefined || !isOwnParameter(sourceCode, node, access.name, fn)) return undefined;
  return { fn, access };
}

const TARGET_WRAPPERS: ReadonlyMap<string, string> = new Map([
  ['AssignmentPattern', 'left'],
  ['RestElement', 'argument'],
]);

const ERASED_WRAPPERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

function outermostWrapper(node: NodeRecord): NodeRecord {
  let current = node;
  let parent = parentOf(current);
  while (parent !== undefined && ERASED_WRAPPERS.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

function isPatternTarget(member: NodeRecord): boolean {
  let current = member;
  for (let parent = parentOf(current); parent !== undefined; parent = parentOf(current)) {
    const type = String(parent['type']);
    if (type === 'ArrayPattern') return true;
    if (type === 'ObjectPattern') return current['type'] === 'RestElement';
    if (type === 'Property') return parent['value'] === current && isInObjectPattern(parent);
    const field = TARGET_WRAPPERS.get(type);
    if (field === undefined || parent[field] !== current) return false;
    current = parent;
  }
  return false;
}

const isInObjectPattern = (property: NodeRecord): boolean =>
  parentOf(property)?.['type'] === 'ObjectPattern';

function isMemberWrite(member: NodeRecord): boolean {
  const parent = parentOf(member);
  switch (parent?.['type']) {
    case 'AssignmentExpression':
      return parent['left'] === member;
    case 'UpdateExpression':
      return true;
    case 'UnaryExpression':
      return parent['operator'] === 'delete';
    case 'ForOfStatement':
    case 'ForInStatement':
      return parent['left'] === member;
    case 'ChainExpression':
      return parent['expression'] === member && isMemberWrite(outermostWrapper(parent));
    default:
      return isPatternTarget(member);
  }
}

function mayBeUse(member: NodeRecord): boolean {
  const property = member['property'];
  if (member['computed'] !== true) return isRecord(property) && property['name'] === 'use';
  const text = literalOf(property);
  return text === undefined || text === 'use';
}

function replacesUse(variable: ScopeVariable): boolean {
  return variable.references.some((reference) => {
    const object = outermostWrapper(asRecord(reference.identifier));
    const member = parentOf(object);
    return (
      member?.['type'] === 'MemberExpression' &&
      member['object'] === object &&
      mayBeUse(member) &&
      isMemberWrite(outermostWrapper(member))
    );
  });
}

function writtenApartFromDeclaration(variable: ScopeVariable): boolean {
  const declared = firstDefinition(variable)?.name;
  const declaredRange = isRecord(declared) ? rangeOf(declared) : undefined;
  return variable.references.some((reference) => {
    if (!reference.isWrite()) return false;
    const identifier = reference.identifier;
    if (declaredRange === undefined || !isRecord(identifier)) return true;
    const [start, end] = rangeOf(identifier);
    return start !== declaredRange[0] || end !== declaredRange[1];
  });
}

export function stableOpContext(
  sourceCode: SourceCode,
  node: NodeRecord,
  names: CoreNames,
): BoundOpContext | undefined {
  const bound = boundOpContext(sourceCode, node, names);
  if (bound === undefined) return undefined;
  const variable = visibleVariable(scopeOf(sourceCode, node), bound.access.name);
  if (variable === undefined || writtenApartFromDeclaration(variable)) return undefined;
  return bound.access.kind === 'member' && replacesUse(variable) ? undefined : bound;
}

export function floatingOwnedCall(
  sourceCode: SourceCode,
  call: NodeRecord,
  names: CoreNames,
): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const exported = importedResultExport(sourceCode, callee, names);
  if (exported !== undefined) return exported;
  const bound = boundOpContext(sourceCode, call, names);
  return bound !== undefined && isContextCallee(callee, bound.access, 'use') ? 'use' : undefined;
}

function resultExportOf(exported: string | undefined): string | undefined {
  return exported !== undefined && FLOATING_RESULT_EXPORTS.has(exported) ? exported : undefined;
}

export function namespaceResultExport(sourceCode: SourceCode, callee: unknown): string | undefined {
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  return resultExportOf(coreCalleeOf(sourceCode)(callee));
}

function importedResultExport(
  sourceCode: SourceCode,
  callee: NodeRecord,
  names: CoreNames,
): string | undefined {
  if (callee['type'] !== 'Identifier') return namespaceResultExport(sourceCode, callee);
  return resultExportOf(importedExport(sourceCode, callee, names));
}
