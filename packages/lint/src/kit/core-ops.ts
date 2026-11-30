import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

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
  /** Text that reaches the member: the destructured name, or `<ctx>.<member>`. */
  readonly text: string;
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

/** Access to member `member` of the context parameter: destructured binding (alias aware) or `<ctx>.<member>`. */
export function accessOfParam(param: unknown, member: string): OpContextAccess | undefined {
  if (!isRecord(param)) return undefined;
  if (param['type'] === 'Identifier') {
    const name = String(param['name']);
    return { text: `${name}.${member}`, kind: 'member', name };
  }
  if (param['type'] !== 'ObjectPattern' || !Array.isArray(param['properties'])) return undefined;
  for (const property of param['properties'] as readonly unknown[]) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const key = property['key'];
    const value = property['value'];
    if (!isRecord(key) || key['name'] !== member || property['computed'] === true) continue;
    const target = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
    if (isRecord(target) && target['type'] === 'Identifier') {
      const name = String(target['name']);
      return { text: name, kind: 'destructured', name };
    }
  }
  return undefined;
}

/** True when the function is the body argument of an `op(...)(body)` call. */
export function isOpBody(fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  const args = call?.['arguments'];
  if (call === undefined || !Array.isArray(args) || args[0] !== fn || !isOpBuild(call, names)) {
    return false;
  }
  const factory = call['callee'];
  return isRecord(factory) && coreExportOf(factory['callee'], names) === 'op';
}

/** How the context parameter of a body function exposes `use` (or any named member), by parameter shape. */
export function contextAccessOf(fn: NodeRecord): OpContextAccess | undefined {
  const params = fn['params'];
  return accessOfParam(Array.isArray(params) ? (params[0] as unknown) : undefined, 'use');
}

/** Context access of the nearest enclosing function that is the body of an `op(...)(body)` call. */
export function opContextAt(node: NodeRecord, names: CoreNames): OpContextAccess | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current) && isOpBody(current, names)) return contextAccessOf(current);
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
