import type { Context } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, rootIdentifier } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import {
  coreMemberOf,
  coreNames,
  coreNamespaces,
  enclosingFunction,
  localNameOf,
} from './core-ops.ts';
import type { CoreNames } from './core-ops.ts';
import { importedNames, isImportedFromBetterEffect } from './imports.ts';
import type { ImportedName } from './imports.ts';
import { memberName } from './scan.ts';

/** Names of the functions whose call creates a resource (released with `await using`). */
export const RESOURCE_FACTORIES: readonly string[] = ['resource'];

/** Names of the methods that take a lease (released with `await using`). */
export const LEASE_METHODS: readonly string[] = ['lease'];

/** Names of the methods that take a permit (released with `using`). */
export const PERMIT_METHODS: readonly string[] = ['acquire'];

/** What an acquisition hands out. */
export type AcquisitionKind = 'resource' | 'lease' | 'permit';

/** Recogniser of handle acquisitions for one file. */
export interface HandleMatcher {
  /** Kind of the acquisition in `init` (one optional outer `await`), or undefined when it is not one. */
  acquisitionKind(init: unknown): AcquisitionKind | undefined;
  /** True when `init` acquires a resource, lease or permit. */
  isAcquisition(init: unknown): boolean;
}

/** A declarator of a declaration that acquires a handle, with its identifier. */
export interface AcquiredBinding {
  readonly declarator: NodeRecord;
  readonly id: NodeRecord;
}

/** The declarators of `declaration` that bind an identifier to an acquisition according to `matcher`; none without a list. */
export function acquiredBindings(
  declaration: NodeRecord,
  matcher: HandleMatcher,
): readonly AcquiredBinding[] {
  const declarators = declaration['declarations'];
  if (!Array.isArray(declarators)) return [];
  const found: AcquiredBinding[] = [];
  for (const declarator of (declarators as readonly unknown[]).filter(isRecord)) {
    const id = declarator['id'];
    if (isRecord(id) && id['type'] === 'Identifier' && matcher.isAcquisition(declarator['init'])) {
      found.push({ declarator, id });
    }
  }
  return found;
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

  const isBetterEffectImport = (identifier: NodeRecord): boolean =>
    isImportedFromBetterEffect(context, imports, identifier);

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
        const root = rootIdentifier(init);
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
      callee['type'] === 'Identifier'
        ? callee['name'] === 'use' || callee['name'] === localNameOf(enclosingFunction(call), 'use')
        : memberName(callee) === 'use';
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
    const method = memberName(callee);
    if (method === undefined || !methods.includes(method)) return false;
    const root = rootIdentifier(callee['object']);
    return (
      root !== undefined && (isBetterEffectImport(root) || handleSources.has(String(root['name'])))
    );
  };

  const acquisitionKind = (init: unknown): AcquisitionKind | undefined => {
    let expression: unknown = init;
    if (isRecord(expression) && expression['type'] === 'AwaitExpression') {
      expression = expression['argument'];
    }
    if (!isRecord(expression) || expression['type'] !== 'CallExpression') return undefined;
    if (isResourceAcquisition(expression)) return 'resource';
    if (isMethodAcquisition(expression, LEASE_METHODS)) return 'lease';
    return isMethodAcquisition(expression, PERMIT_METHODS) ? 'permit' : undefined;
  };

  return { acquisitionKind, isAcquisition: (init) => acquisitionKind(init) !== undefined };
}
