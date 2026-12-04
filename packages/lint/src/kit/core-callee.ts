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
type Variable = Scope['variables'][number];

const scopeOf = (sourceCode: SourceCode, node: NodeRecord): Scope | null =>
  sourceCode.getScope(asNode(node) as Parameters<SourceCode['getScope']>[0]);

const firstDefinition = (variable: Variable): DefinitionOf | undefined =>
  variable.defs[0] as DefinitionOf | undefined;

const isImport = (variable: Variable): boolean => firstDefinition(variable)?.type === 'ImportBinding';

/** The nearest variable of that name visible from `scope`, if the file declares one. */
function lookup(scope: Scope | null, name: string): Variable | undefined {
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
    const variable = lookup(scopeAt(callee), name);
    if (variable === undefined) return aliasBase(name) ?? name;
    return isImport(variable) ? names.get(name) : undefined;
  };
  const member = (callee: NodeRecord): string | undefined => {
    const parts = namespaceMember(callee, namespaces);
    if (parts === undefined) return undefined;
    const variable = lookup(scopeAt(callee), parts.namespace);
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

/** The op body around a node and the way its context reaches `use`, both proven by binding. */
export interface BoundOpContext {
  readonly fn: NodeRecord;
  readonly access: OpContextAccess;
}

/** True when the builder of the op body `fn` (the `op` of `op('name')(fn)`) is the `op` import of core. */
function isCoreBuilder(sourceCode: SourceCode, fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  const factory = call?.['callee'];
  const root = isRecord(factory) ? factory['callee'] : undefined;
  if (!isRecord(root) || root['type'] !== 'Identifier') return false;
  const name = String(root['name']);
  const variable = lookup(scopeOf(sourceCode, root), name);
  return variable !== undefined && isImport(variable) && names.get(name) === 'op';
}

/** True when `name`, seen from `node`, is a parameter of the function `fn` itself. */
function isOwnParameter(
  sourceCode: SourceCode,
  node: NodeRecord,
  name: string,
  fn: NodeRecord,
): boolean {
  const variable = lookup(scopeOf(sourceCode, node), name);
  const definition = variable === undefined ? undefined : firstDefinition(variable);
  if (definition?.type !== 'Parameter' || !isRecord(definition.node)) return false;
  const [start, end] = rangeOf(definition.node);
  const [fnStart, fnEnd] = rangeOf(fn);
  return start === fnStart && end === fnEnd;
}

/**
 * The op body around `node` and its context access, when the builder is the core `op` import and the access name,
 * seen from `node`, is still the parameter of that body (a shadowing parameter or local gives undefined).
 */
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

/** True when the destructuring target `node` takes only a default or a rest around the member it names. */
function decoratesTarget(parent: NodeRecord, child: NodeRecord): boolean {
  if (parent['type'] === 'AssignmentPattern') return parent['left'] === child;
  return parent['type'] === 'RestElement' && parent['argument'] === child;
}

/** True when a destructuring pattern writes to `member`; a default value and a computed key are reads. */
function isPatternTarget(member: NodeRecord): boolean {
  let current = member;
  let parent = parentOf(current);
  while (parent !== undefined && decoratesTarget(parent, current)) {
    current = parent;
    parent = parentOf(current);
  }
  if (parent === undefined) return false;
  if (parent['type'] === 'ArrayPattern') return true;
  if (parent['type'] === 'ObjectPattern') return current['type'] === 'RestElement';
  return parent['type'] === 'Property' && parent['value'] === current && isPatternOf(parent);
}

const isPatternOf = (property: NodeRecord): boolean =>
  parentOf(property)?.['type'] === 'ObjectPattern';

/** True when the member access is assigned to, updated, deleted, or the target of a loop or a pattern. */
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
    default:
      return isPatternTarget(member);
  }
}

/** True when the member may be `use`: a plain name, or a computed key that is not another string literal. */
function mayBeUse(member: NodeRecord): boolean {
  const property = member['property'];
  if (member['computed'] !== true) return isRecord(property) && property['name'] === 'use';
  const text = literalOf(property);
  return text === undefined || text === 'use';
}

/** True when a reference of the context object writes its `use` member. */
function replacesUse(variable: Variable): boolean {
  return variable.references.some((reference) => {
    const identifier = reference.identifier as unknown as NodeRecord;
    const member = parentOf(identifier);
    return (
      member?.['type'] === 'MemberExpression' &&
      member['object'] === identifier &&
      mayBeUse(member) &&
      isMemberWrite(member)
    );
  });
}

/**
 * As `boundOpContext`, and only when the access is never written either: the name has no write reference, and for
 * `ctx.use` no assignment, update, delete or destructuring target replaces the `use` member. Only a fix that inserts
 * the access may rely on it. Writes through an alias and `Object.assign(ctx, ...)` are not tracked.
 */
export function stableOpContext(
  sourceCode: SourceCode,
  node: NodeRecord,
  names: CoreNames,
): BoundOpContext | undefined {
  const bound = boundOpContext(sourceCode, node, names);
  if (bound === undefined) return undefined;
  const variable = lookup(scopeOf(sourceCode, node), bound.access.name);
  if (variable === undefined || variable.references.some((reference) => reference.isWrite())) {
    return undefined;
  }
  return bound.access.kind === 'member' && replacesUse(variable) ? undefined : bound;
}

/** The core export that no-floating-op reports a dropped call of, or undefined when another rule owns the call. */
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

/** `run`, `settle` or `asResult` when the callee is a name bound to that import of core. */
function importedResultExport(
  sourceCode: SourceCode,
  callee: NodeRecord,
  names: CoreNames,
): string | undefined {
  if (callee['type'] !== 'Identifier') return undefined;
  const name = String(callee['name']);
  const variable = lookup(scopeOf(sourceCode, callee), name);
  const exported = names.get(name);
  const owned = exported !== undefined && FLOATING_RESULT_EXPORTS.has(exported);
  return owned && variable !== undefined && isImport(variable) ? exported : undefined;
}
