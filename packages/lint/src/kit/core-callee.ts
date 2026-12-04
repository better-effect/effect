import type { Scope, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, literalOf, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { aliasBase } from './emitted-names.ts';
import {
  FLOATING_RESULT_EXPORTS,
  contextAccessOf,
  coreNames,
  coreNamespaces,
  isContextCallee,
  opBodyAt,
} from './core-ops.ts';
import type { CoreNames, OpContextAccess } from './core-ops.ts';

/** The `@better-effect/core` export a callee stands for (`map`, `settle`, ...), or undefined when it is not one. */
export type CoreCallee = (callee: unknown) => string | undefined;

type DefinitionOf = { readonly type?: unknown; readonly node?: unknown };

export type ScopeVariable = Scope['variables'][number];

const scopeOf = (sourceCode: SourceCode, node: NodeRecord): Scope | null =>
  sourceCode.getScope(asNode(node) as Parameters<SourceCode['getScope']>[0]);

const firstDefinition = (variable: ScopeVariable): DefinitionOf | undefined => variable.defs[0];

const isImport = (variable: ScopeVariable): boolean =>
  firstDefinition(variable)?.type === 'ImportBinding';

/** The nearest variable of that name visible from `scope`, if the file declares one. */
export function visibleVariable(scope: Scope | null, name: string): ScopeVariable | undefined {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
    current = current.upper;
  }
  return undefined;
}

const resolvers = new WeakMap<SourceCode, CoreCallee>();

/**
 * Resolves callees to core exports by their BINDING, not their spelling. A bare name is the core export when it is
 * bound to a value import of `@better-effect/core` (alias aware); a name bound to anything else (an own function, an
 * import from another module, a parameter) is not. A name bound to nothing stays the export of that name: the import
 * may be added by a later pass of the codemod. `ns.member` is the export `member` when `ns` is a namespace import of
 * core.
 */
export function coreCalleeOf(sourceCode: SourceCode): CoreCallee {
  const cached = resolvers.get(sourceCode);
  if (cached !== undefined) return cached;
  const resolver = build(sourceCode);
  resolvers.set(sourceCode, resolver);
  return resolver;
}

function build(sourceCode: SourceCode): CoreCallee {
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

/** `ns.member` of a known namespace, with a plain (non-computed) property. */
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
  if (!isRecord(root) || root['type'] !== 'Identifier') return false;
  const name = String(root['name']);
  const variable = visibleVariable(scopeOf(sourceCode, root), name);
  return variable !== undefined && isImport(variable) && names.get(name) === 'op';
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
    const object = outermostWrapper(reference.identifier as unknown as NodeRecord);
    const member = parentOf(object);
    return (
      member?.['type'] === 'MemberExpression' &&
      member['object'] === object &&
      mayBeUse(member) &&
      isMemberWrite(outermostWrapper(member))
    );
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
  if (variable === undefined || variable.references.some((reference) => reference.isWrite())) {
    return undefined;
  }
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

function importedResultExport(
  sourceCode: SourceCode,
  callee: NodeRecord,
  names: CoreNames,
): string | undefined {
  if (callee['type'] !== 'Identifier') return undefined;
  const name = String(callee['name']);
  const variable = visibleVariable(scopeOf(sourceCode, callee), name);
  const exported = names.get(name);
  const owned = exported !== undefined && FLOATING_RESULT_EXPORTS.has(exported);
  return owned && variable !== undefined && isImport(variable) ? exported : undefined;
}
