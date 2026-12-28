import type { Context, Variable } from '@oxlint/plugins';
import { descendantsInOrder, isRecord, rangeOf, rootIdentifier } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeOf } from '../../kit/imports.ts';
import { referenceTo } from '../../kit/node-guards.ts';

export interface VariableUse {
  readonly node: NodeRecord;
  readonly variable: Variable;
}

export function variableOf(context: Context, identifier: NodeRecord): Variable | undefined {
  return referenceTo(identifier, scopeOf(context, identifier))?.resolved ?? undefined;
}

export function rootVariableOf(context: Context, result: NodeRecord): Variable | undefined {
  const root = rootIdentifier(result);
  return root === undefined ? undefined : variableOf(context, root);
}

export function variablesUsedIn(
  context: Context,
  nodes: readonly NodeRecord[],
): readonly VariableUse[] {
  return nodes
    .flatMap((node) => [node, ...descendantsInOrder(node)])
    .flatMap((node) => {
      const variable = node['type'] === 'Identifier' ? variableOf(context, node) : undefined;
      return variable === undefined ? [] : [{ node, variable }];
    });
}

function hasOwnType(name: unknown): boolean {
  return isRecord(name) && isRecord(name['typeAnnotation']);
}

function isDeclaredWith(variable: Variable, root: Variable): boolean {
  return variable.defs.some((one) =>
    root.defs.some((other) => one.node === other.node && !hasOwnType(other.name)),
  );
}

function initialValuesOf(variable: Variable): readonly NodeRecord[] {
  return variable.defs.flatMap((definition) => {
    const node: unknown = definition.node;
    const init = isRecord(node) ? node['init'] : undefined;
    return isRecord(init) ? [init] : [];
  });
}

function isRelated(context: Context, variable: Variable, root: Variable): boolean {
  const found = new Set([variable]);
  for (const current of found) {
    if (current === root || isDeclaredWith(current, root)) return true;
    for (const use of variablesUsedIn(context, initialValuesOf(current))) {
      found.add(use.variable);
    }
  }
  return false;
}

export function touchesBefore(
  context: Context,
  nodes: readonly NodeRecord[],
  root: Variable,
  end: number,
): boolean {
  return variablesUsedIn(context, nodes).some(
    ({ node, variable }) => rangeOf(node)[0] < end && isRelated(context, variable, root),
  );
}
