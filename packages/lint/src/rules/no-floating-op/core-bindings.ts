import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const CORE_SOURCE = '@better-effect/core';

/** Core exports the rule recognises, keyed by local name. */
export type CoreNames = ReadonlyMap<string, string>;

/** Local name to imported name for the value imports of `@better-effect/core` (alias aware). */
export function coreNames(program: Node): CoreNames {
  const names = new Map<string, string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return names;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || source['value'] !== CORE_SOURCE) continue;
    if (statement['importKind'] === 'type' || !Array.isArray(statement['specifiers'])) continue;
    for (const specifier of statement['specifiers'] as readonly unknown[]) {
      if (!isRecord(specifier) || specifier['type'] !== 'ImportSpecifier') continue;
      if (specifier['importKind'] === 'type') continue;
      const imported = specifier['imported'];
      const local = specifier['local'];
      const importedName = isRecord(imported) ? (imported['name'] ?? imported['value']) : undefined;
      if (
        typeof importedName === 'string' &&
        isRecord(local) &&
        typeof local['name'] === 'string'
      ) {
        names.set(local['name'], importedName);
      }
    }
  }
  return names;
}

/** The core export a callee identifier names, or undefined. */
export function coreExportOf(callee: unknown, names: CoreNames): string | undefined {
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return undefined;
  return names.get(String(callee['name']));
}

/** True for `op(...)(body)` and `airlock(...)(call)`: an op that is built, not run. */
export function isOpBuild(node: unknown, names: CoreNames): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const factory = node['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return false;
  const name = coreExportOf(factory['callee'], names);
  return name === 'op' || name === 'airlock';
}

/** How the op context is reachable inside an op body. */
export interface OpContextAccess {
  /** Text that calls `use`: the destructured name, or `<ctx>.use`. */
  readonly useText: string;
  /** Name of the identifier or member object that identifies the `use` callee. */
  readonly kind: 'destructured' | 'member';
  readonly name: string;
}

export function isFunctionNode(node: NodeRecord): boolean {
  const type = node['type'];
  return (
    type === 'ArrowFunctionExpression' ||
    type === 'FunctionExpression' ||
    type === 'FunctionDeclaration'
  );
}

function accessOfParam(param: unknown): OpContextAccess | undefined {
  if (!isRecord(param)) return undefined;
  if (param['type'] === 'Identifier') {
    const name = String(param['name']);
    return { useText: `${name}.use`, kind: 'member', name };
  }
  if (param['type'] !== 'ObjectPattern' || !Array.isArray(param['properties'])) return undefined;
  for (const property of param['properties'] as readonly unknown[]) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const key = property['key'];
    const value = property['value'];
    if (!isRecord(key) || key['name'] !== 'use' || property['computed'] === true) continue;
    const target = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
    if (isRecord(target) && target['type'] === 'Identifier') {
      const name = String(target['name']);
      return { useText: name, kind: 'destructured', name };
    }
  }
  return undefined;
}

/** Context access of the nearest enclosing function that is the body of an `op(...)(body)` call. */
export function opContextAt(node: NodeRecord, names: CoreNames): OpContextAccess | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current)) {
      const call = parentOf(current);
      const args = call?.['arguments'];
      if (
        call !== undefined &&
        Array.isArray(args) &&
        args[0] === current &&
        isOpBuild(call, names) &&
        coreExportOf(asRecord(call['callee'] as Node)['callee'], names) === 'op'
      ) {
        const params = current['params'];
        return accessOfParam(Array.isArray(params) ? (params[0] as unknown) : undefined);
      }
    }
    current = parentOf(current);
  }
  return undefined;
}

/** Nearest enclosing function, or undefined at module top level. */
export function enclosingFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current)) return current;
    current = parentOf(current);
  }
  return undefined;
}
