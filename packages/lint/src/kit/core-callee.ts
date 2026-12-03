import type { Scope, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { aliasBase } from './emitted-names.ts';
import { coreNames, coreNamespaces } from './core-ops.ts';

/** The `@better-effect/core` export a callee stands for (`map`, `settle`, ...), or undefined when it is not one. */
export type CoreCallee = (callee: unknown) => string | undefined;

type DefinitionOf = { readonly type?: unknown };

/** A variable of a file, as the scope analysis of the host gives it. */
export type ScopeVariable = Scope['variables'][number];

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
  const scopeAt = (node: NodeRecord): Scope | null =>
    sourceCode.getScope(asNode(node) as Parameters<SourceCode['getScope']>[0]);
  const isImport = (variable: ScopeVariable): boolean =>
    (variable.defs[0] as DefinitionOf | undefined)?.type === 'ImportBinding';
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
