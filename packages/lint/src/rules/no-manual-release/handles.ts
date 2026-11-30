import type { Context, Scope } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { importedNames, resolvesToImport } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';

/** Names of the functions whose call creates a resource. */
export const RESOURCE_FACTORIES: readonly string[] = ['resource'];

/** Names of the methods that take a lease. */
export const LEASE_METHODS: readonly string[] = ['lease'];

/** Names of the methods that take a permit. */
export const PERMIT_METHODS: readonly string[] = ['acquire'];

/** Recogniser of handle acquisitions for one file. */
export interface HandleMatcher {
  /** True when `init` (one optional outer `await`) acquires a resource, lease or permit. */
  isAcquisition(init: unknown): boolean;
}

function propertyName(callee: NodeRecord): string | undefined {
  const property = callee['property'];
  return callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(property) &&
    typeof property['name'] === 'string'
    ? property['name']
    : undefined;
}

function rootOf(node: unknown): NodeRecord | undefined {
  let current: unknown = node;
  while (isRecord(current)) {
    if (current['type'] === 'Identifier') return current;
    if (current['type'] === 'CallExpression') current = current['callee'];
    else if (current['type'] === 'MemberExpression') current = current['object'];
    else return undefined;
  }
  return undefined;
}

/** Builds the matcher of the file whose program node is `program`. */
export function createHandleMatcher(context: Context, program: NodeRecord): HandleMatcher {
  const names: CoreNames = coreNames(program as unknown as Parameters<typeof coreNames>[0]);
  const namespaces = coreNamespaces(program as unknown as Parameters<typeof coreNamespaces>[0]);
  const imports: ReadonlyMap<string, ImportedName> = importedNames(
    program as unknown as Parameters<typeof importedNames>[0],
  );
  const resourceConstants = new Set<string>();
  const handleSources = new Set<string>();

  const scopeOf = (node: NodeRecord): Scope | null =>
    context.sourceCode.getScope(
      node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
    );

  const isBetterEffectImport = (identifier: NodeRecord): boolean => {
    const name = String(identifier['name']);
    const entry = imports.get(name);
    return (
      entry !== undefined &&
      entry.source.startsWith('@better-effect/') &&
      resolvesToImport(scopeOf(identifier), name)
    );
  };

  const isResourceCall = (node: unknown): boolean =>
    isRecord(node) &&
    node['type'] === 'CallExpression' &&
    RESOURCE_FACTORIES.includes(coreMemberOf(node['callee'], names, namespaces) ?? '');

  const collect = (node: NodeRecord): void => {
    if (node['type'] === 'VariableDeclarator') {
      const id = node['id'];
      const init = node['init'];
      if (isRecord(id) && id['type'] === 'Identifier' && isRecord(init)) {
        const name = String(id['name']);
        if (isResourceCall(init)) resourceConstants.add(name);
        const root = rootOf(init);
        if (init['type'] === 'CallExpression' && root !== undefined && isBetterEffectImport(root)) {
          handleSources.add(name);
        }
      }
    }
    for (const child of childNodes(node)) collect(child);
  };
  collect(asRecord(program as unknown as Parameters<typeof asRecord>[0]));

  const isResourceAcquisition = (call: NodeRecord): boolean => {
    const callee = call['callee'];
    if (!isRecord(callee)) return false;
    const calls =
      callee['type'] === 'Identifier' ? callee['name'] === 'use' : propertyName(callee) === 'use';
    const args = call['arguments'];
    const first: unknown = Array.isArray(args) ? args[0] : undefined;
    if (!calls || !isRecord(first)) return false;
    return (
      isResourceCall(first) ||
      (first['type'] === 'Identifier' && resourceConstants.has(String(first['name'])))
    );
  };

  const isMethodAcquisition = (call: NodeRecord, methods: readonly string[]): boolean => {
    const callee = call['callee'];
    if (!isRecord(callee)) return false;
    const method = propertyName(callee);
    if (method === undefined || !methods.includes(method)) return false;
    const root = rootOf(callee['object']);
    return (
      root !== undefined && (isBetterEffectImport(root) || handleSources.has(String(root['name'])))
    );
  };

  return {
    isAcquisition(init) {
      let expression: unknown = init;
      if (isRecord(expression) && expression['type'] === 'AwaitExpression') {
        expression = expression['argument'];
      }
      if (!isRecord(expression) || expression['type'] !== 'CallExpression') return false;
      return (
        isResourceAcquisition(expression) ||
        isMethodAcquisition(expression, LEASE_METHODS) ||
        isMethodAcquisition(expression, PERMIT_METHODS)
      );
    },
  };
}
