import type { Context, Node, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  programOf,
  rangeOf,
} from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isHiddenInModule } from './effect-bindings.ts';
import { isImportedCallee } from './imports.ts';
import { listOf, scopeAt, visibleVariable } from './node-guards.ts';

const CORE_SOURCE = '@better-effect/core';

export type CoreNames = ReadonlyMap<string, string>;

function coreSpecifiers(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return [];
  const found: NodeRecord[] = [];
  for (const statement of listOf(body)) {
    if (isCoreValueImport(statement))
      found.push(...listOf(statement['specifiers']).filter(isRecord));
  }
  return found;
}

function isCoreValueImport(statement: unknown): statement is NodeRecord {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return false;
  const source = statement['source'];
  return isRecord(source) && source['value'] === CORE_SOURCE && statement['importKind'] !== 'type';
}

function namedImport(specifier: NodeRecord): readonly [string, string] | undefined {
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type')
    return undefined;
  const imported = specifier['imported'];
  const local = specifier['local'];
  const importedName = isRecord(imported) ? (imported['name'] ?? imported['value']) : undefined;
  if (typeof importedName !== 'string' || !isRecord(local)) return undefined;
  return typeof local['name'] === 'string' ? [local['name'], importedName] : undefined;
}

export function coreNames(program: Node): CoreNames {
  const names = new Map<string, string>();
  for (const specifier of coreSpecifiers(program)) {
    const entry = namedImport(specifier);
    if (entry !== undefined) names.set(entry[0], entry[1]);
  }
  return names;
}

export const FLOATING_RESULT_EXPORTS: ReadonlySet<string> = new Set(['run', 'settle', 'asResult']);

function spelledExportOf(callee: unknown, names: CoreNames): string | undefined {
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return undefined;
  return names.get(String(callee['name']));
}

export function coreExportOf(callee: unknown, names: CoreNames): string | undefined {
  const exported = spelledExportOf(callee, names);
  if (exported === undefined || !isRecord(callee)) return undefined;
  return isHiddenInModule(callee, String(callee['name'])) ? undefined : exported;
}

export function coreBuilderOf(callee: unknown, names: CoreNames): 'op' | 'airlock' | undefined {
  if (!isRecord(callee)) return undefined;
  const program = callee['type'] === 'MemberExpression' ? programOf(callee) : undefined;
  const exported =
    program === undefined
      ? coreExportOf(callee, names)
      : coreMemberOf(callee, names, coreNamespaces(asNode(program)));
  return exported === 'op' || exported === 'airlock' ? exported : undefined;
}

export function isOpBuild(node: unknown, names: CoreNames): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const factory = node['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return false;
  return coreBuilderOf(factory['callee'], names) !== undefined;
}

export interface OpContextAccess {
  readonly text: string;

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

function destructuredName(property: unknown, member: string): string | undefined {
  if (!isRecord(property) || property['type'] !== 'Property') return undefined;
  const key = property['key'];
  if (!isRecord(key) || key['name'] !== member || property['computed'] === true) return undefined;
  const value = property['value'];
  const target = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
  return isRecord(target) && target['type'] === 'Identifier' ? String(target['name']) : undefined;
}

export function accessOfParam(param: unknown, member: string): OpContextAccess | undefined {
  if (!isRecord(param)) return undefined;
  if (param['type'] === 'Identifier') {
    const name = String(param['name']);
    return { text: `${name}.${member}`, kind: 'member', name };
  }
  if (param['type'] !== 'ObjectPattern' || !Array.isArray(param['properties'])) return undefined;
  for (const property of listOf(param['properties'])) {
    const name = destructuredName(property, member);
    if (name !== undefined) return { text: name, kind: 'destructured', name };
  }
  return undefined;
}

export function isOpBody(fn: NodeRecord, names: CoreNames): boolean {
  const call = parentOf(fn);
  const args = call?.['arguments'];
  if (call === undefined || !Array.isArray(args) || args[0] !== fn || !isOpBuild(call, names)) {
    return false;
  }
  const factory = call['callee'];
  return isRecord(factory) && coreBuilderOf(factory['callee'], names) === 'op';
}

export function contextAccessOf(fn: NodeRecord, member = 'use'): OpContextAccess | undefined {
  const params = fn['params'];
  return accessOfParam(listOf(params)[0], member);
}

export function localNameOf(
  fn: NodeRecord | undefined,
  member: string,
  fallback: string = member,
): string {
  const access = fn === undefined ? undefined : contextAccessOf(fn, member);
  return access?.kind === 'destructured' ? access.name : fallback;
}

export function opBodyAt(node: NodeRecord, names: CoreNames): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current) && isOpBody(current, names)) return current;
    current = parentOf(current);
  }
  return undefined;
}

export function opContextAt(node: NodeRecord, names: CoreNames): OpContextAccess | undefined {
  const fn = opBodyAt(node, names);
  return fn === undefined ? undefined : contextAccessOf(fn);
}

export function enclosingFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current)) return current;
    current = parentOf(current);
  }
  return undefined;
}

export function isAirlockConstant(
  sourceCode: SourceCode,
  callee: NodeRecord,
  isAirlockFactory: (factory: unknown) => boolean,
): boolean {
  if (callee['type'] !== 'Identifier') return false;
  const variable = visibleVariable(scopeAt(sourceCode, callee), String(callee['name']));
  const definition = variable?.defs[0];
  if (definition?.type !== 'Variable' || !isRecord(definition.node)) return false;
  if (!isRecord(definition.parent) || definition.parent.kind !== 'const') return false;
  const init = definition.node.init;
  if (!isRecord(init) || init['type'] !== 'CallExpression') return false;
  return isAirlockFactory(init['callee']);
}

export function isAirlockCallback(
  sourceCode: SourceCode,
  fn: NodeRecord,
  names: CoreNames,
): boolean {
  const call = parentOf(fn);
  const args = call?.['arguments'];
  if (call?.['type'] !== 'CallExpression') return false;
  if (!Array.isArray(args) || args[0] !== fn) return false;
  const callee = call['callee'];
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') {
    return isAirlockConstant(
      sourceCode,
      callee,
      (factory) => importedCoreMemberOf(sourceCode, factory, names) === 'airlock',
    );
  }
  return (
    callee['type'] === 'CallExpression' &&
    importedCoreMemberOf(sourceCode, callee['callee'], names) === 'airlock'
  );
}

export function isAirlockSyncCallback(
  sourceCode: SourceCode,
  fn: NodeRecord,
  names: CoreNames,
): boolean {
  const call = parentOf(fn);
  if (call?.['type'] !== 'CallExpression' || listOf(call['arguments'])[0] !== fn) return false;
  return importedCoreMemberOf(sourceCode, call['callee'], names) === 'airlockSync';
}

export function emptyParens(fn: NodeRecord, sourceText: string): [number, number] | undefined {
  const [start] = rangeOf(fn);
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  const [bodyStart] = rangeOf(body);
  const match = /\(\s*\)/.exec(sourceText.slice(start, bodyStart));
  return match === null ? undefined : [start + match.index, start + match.index + match[0].length];
}

export function hasUseStrictDirective(fn: NodeRecord): boolean {
  const body = fn['body'];
  return (
    isRecord(body) &&
    nodesOf(body['body']).some((statement) => statement['directive'] === 'use strict')
  );
}

export function emptyParensForPattern(
  fn: NodeRecord,
  sourceText: string,
): [number, number] | undefined {
  return hasUseStrictDirective(fn) ? undefined : emptyParens(fn, sourceText);
}

export function coreNamespaces(program: Node): ReadonlySet<string> {
  const found = new Set<string>();
  for (const specifier of coreSpecifiers(program)) {
    const type = specifier['type'];
    if (type !== 'ImportNamespaceSpecifier' && type !== 'ImportDefaultSpecifier') continue;
    const local = specifier['local'];
    if (isRecord(local) && typeof local['name'] === 'string') found.add(local['name']);
  }
  return found;
}

function namespaceMemberOf(
  callee: NodeRecord,
  namespaces: ReadonlySet<string>,
): string | undefined {
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const { object, property } = callee;
  const namespace = identifierName(object);
  if (!isRecord(object) || namespace === undefined || !namespaces.has(namespace)) return undefined;
  return isHiddenInModule(object, namespace) ? undefined : identifierName(property);
}

export function coreMemberOf(
  callee: unknown,
  names: CoreNames,
  namespaces: ReadonlySet<string>,
): string | undefined {
  if (!isRecord(callee)) return undefined;
  return callee['type'] === 'Identifier'
    ? coreExportOf(callee, names)
    : namespaceMemberOf(callee, namespaces);
}

export function importedCoreMemberOf(
  sourceCode: SourceCode,
  callee: unknown,
  names: CoreNames,
): string | undefined {
  const member = coreMemberOf(callee, names, coreNamespaces(sourceCode.ast));
  if (member === undefined || !isRecord(callee)) return undefined;
  const identifier = callee['type'] === 'Identifier' ? callee : callee['object'];
  if (!isRecord(identifier) || identifier['type'] !== 'Identifier') return undefined;
  const variable = visibleVariable(scopeAt(sourceCode, identifier), String(identifier['name']));
  return variable?.defs[0]?.type === 'ImportBinding' ? member : undefined;
}

export function namesContextMember(
  callee: unknown,
  access: OpContextAccess,
  member: string,
): boolean {
  if (!isRecord(callee)) return false;
  if (access.kind === 'destructured') {
    return callee['type'] === 'Identifier' && callee['name'] === access.name;
  }
  const object = callee['object'];
  const property = callee['property'];
  return (
    callee['type'] === 'MemberExpression' &&
    isRecord(object) &&
    object['name'] === access.name &&
    isRecord(property) &&
    property['name'] === member
  );
}

export function isContextCallee(callee: unknown, access: OpContextAccess, member: string): boolean {
  return (
    isRecord(callee) && callee['computed'] !== true && namesContextMember(callee, access, member)
  );
}

export interface CoreImports {
  read: (program: Node) => void;
  names: () => CoreNames;
  memberOf: (callee: unknown) => string | undefined;
  isImported: (callee: unknown, member: string) => boolean;
  isLocalAirlock: (callee: NodeRecord) => boolean;
}

export function createCoreImports(context: Context): CoreImports {
  let names: CoreNames = new Map();
  let namespaces: ReadonlySet<string> = new Set();
  const memberOf = (callee: unknown): string | undefined => coreMemberOf(callee, names, namespaces);
  return {
    read(program) {
      names = coreNames(program);
      namespaces = coreNamespaces(program);
    },
    names: () => names,
    memberOf,
    isImported: (callee, member) =>
      isRecord(callee) && memberOf(callee) === member && isImportedCallee(context, callee),
    isLocalAirlock: (callee) =>
      callee['type'] === 'CallExpression'
        ? importedCoreMemberOf(context.sourceCode, callee['callee'], names) === 'airlock'
        : isAirlockConstant(
            context.sourceCode,
            callee,
            (factory) => importedCoreMemberOf(context.sourceCode, factory, names) === 'airlock',
          ),
  };
}
