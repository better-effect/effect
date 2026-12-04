import type { Context, Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isImportedCallee } from './imports.ts';

const CORE_SOURCE = '@better-effect/core';

/** Core exports the rule recognises, keyed by local name. */
export type CoreNames = ReadonlyMap<string, string>;

/** Specifier records of the value imports of `@better-effect/core` (type-only declarations skipped). */
function coreSpecifiers(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return [];
  const found: NodeRecord[] = [];
  for (const statement of body as readonly unknown[]) {
    if (isCoreValueImport(statement) && Array.isArray(statement['specifiers'])) {
      found.push(...(statement['specifiers'] as readonly unknown[]).filter(isRecord));
    }
  }
  return found;
}

function isCoreValueImport(statement: unknown): statement is NodeRecord {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return false;
  const source = statement['source'];
  return isRecord(source) && source['value'] === CORE_SOURCE && statement['importKind'] !== 'type';
}

/** `[local, imported]` of a value `ImportSpecifier`, or undefined for any other shape. */
function namedImport(specifier: NodeRecord): readonly [string, string] | undefined {
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type')
    return undefined;
  const imported = specifier['imported'];
  const local = specifier['local'];
  const importedName = isRecord(imported) ? (imported['name'] ?? imported['value']) : undefined;
  if (typeof importedName !== 'string' || !isRecord(local)) return undefined;
  return typeof local['name'] === 'string' ? [local['name'], importedName] : undefined;
}

/** Local name to imported name for the value imports of `@better-effect/core` (alias aware). */
export function coreNames(program: Node): CoreNames {
  const names = new Map<string, string>();
  for (const specifier of coreSpecifiers(program)) {
    const entry = namedImport(specifier);
    if (entry !== undefined) names.set(entry[0], entry[1]);
  }
  return names;
}

/** Core functions whose result carries a failure and must not be dropped. */
export const FLOATING_RESULT_EXPORTS: ReadonlySet<string> = new Set(['run', 'settle', 'asResult']);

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

/** Local binding that a destructured property `member` introduces (alias and default aware). */
function destructuredName(property: unknown, member: string): string | undefined {
  if (!isRecord(property) || property['type'] !== 'Property') return undefined;
  const key = property['key'];
  if (!isRecord(key) || key['name'] !== member || property['computed'] === true) return undefined;
  const value = property['value'];
  const target = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
  return isRecord(target) && target['type'] === 'Identifier' ? String(target['name']) : undefined;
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
    const name = destructuredName(property, member);
    if (name !== undefined) return { text: name, kind: 'destructured', name };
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
export function contextAccessOf(fn: NodeRecord, member = 'use'): OpContextAccess | undefined {
  const params = fn['params'];
  return accessOfParam(Array.isArray(params) ? (params[0] as unknown) : undefined, member);
}

/**
 * Local name the body function `fn` binds context member `member` to (`{ use: step }` gives `step`), or `fallback`
 * when the parameter does not destructure the member (a plain parameter, no parameter, or an undefined function).
 */
export function localNameOf(
  fn: NodeRecord | undefined,
  member: string,
  fallback: string = member,
): string {
  const access = fn === undefined ? undefined : contextAccessOf(fn, member);
  return access?.kind === 'destructured' ? access.name : fallback;
}

/** The nearest enclosing function (at any depth) that is the body of an `op(...)(body)` call. */
export function opBodyAt(node: NodeRecord, names: CoreNames): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isFunctionNode(current) && isOpBody(current, names)) return current;
    current = parentOf(current);
  }
  return undefined;
}

/** Context access (`use`) of the nearest enclosing op body. */
export function opContextAt(node: NodeRecord, names: CoreNames): OpContextAccess | undefined {
  const fn = opBodyAt(node, names);
  return fn === undefined ? undefined : contextAccessOf(fn);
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

/** Declarators of a top-level statement (`const a = …`, `export const a = …`). */
function declaratorsOf(statement: unknown): readonly unknown[] {
  if (!isRecord(statement)) return [];
  const declaration =
    statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
  if (!isRecord(declaration) || !Array.isArray(declaration['declarations'])) return [];
  return declaration['declarations'] as readonly unknown[];
}

/** Name of a declarator initialised by an `airlock(...)` call. */
function airlockDeclaratorName(declarator: unknown, names: CoreNames): string | undefined {
  if (!isRecord(declarator)) return undefined;
  const id = declarator['id'];
  const init = declarator['init'];
  if (!isRecord(id) || id['type'] !== 'Identifier') return undefined;
  if (!isRecord(init) || init['type'] !== 'CallExpression') return undefined;
  return coreExportOf(init['callee'], names) === 'airlock' ? String(id['name']) : undefined;
}

/** Names of top-level constants initialised by an `airlock(...)` call (airlock wrappers of this file). */
export function airlockWrappers(program: Node, names: CoreNames): ReadonlySet<string> {
  const wrappers = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return wrappers;
  for (const statement of body as readonly unknown[]) {
    for (const declarator of declaratorsOf(statement)) {
      const name = airlockDeclaratorName(declarator, names);
      if (name !== undefined) wrappers.add(name);
    }
  }
  return wrappers;
}

/** True when the function is the callback of `airlock(...)(cb)` or of a call of an airlock wrapper constant. */
export function isAirlockCallback(
  fn: NodeRecord,
  names: CoreNames,
  wrappers: ReadonlySet<string>,
): boolean {
  const call = parentOf(fn);
  const args = call?.['arguments'];
  if (call === undefined || call['type'] !== 'CallExpression') return false;
  if (!Array.isArray(args) || args[0] !== fn) return false;
  const callee = call['callee'];
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') return wrappers.has(String(callee['name']));
  return callee['type'] === 'CallExpression' && coreExportOf(callee['callee'], names) === 'airlock';
}

/** `[start, end]` of the `()` of a function without parameters, found in the function head. */
export function emptyParens(fn: NodeRecord, sourceText: string): [number, number] | undefined {
  const [start] = rangeOf(fn);
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  const [bodyStart] = rangeOf(body);
  const match = /\(\s*\)/.exec(sourceText.slice(start, bodyStart));
  return match === null ? undefined : [start + match.index, start + match.index + match[0].length];
}

/** Local names bound to the whole `@better-effect/core` module (`import * as core from ...`, default import). */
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

/** The core export a callee names, as a bare identifier (alias aware) or as a member of a core namespace. */
export function coreMemberOf(
  callee: unknown,
  names: CoreNames,
  namespaces: ReadonlySet<string>,
): string | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return names.get(String(callee['name']));
  const object = callee['object'];
  const property = callee['property'];
  if (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(object) &&
    object['type'] === 'Identifier' &&
    namespaces.has(String(object['name'])) &&
    isRecord(property) &&
    typeof property['name'] === 'string'
  ) {
    return property['name'];
  }
  return undefined;
}

/**
 * True when `callee` is written as context member `member`: its destructured binding, or a read of that name from
 * the context object, a computed read included.
 */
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

/** True when `callee` is context member `member`: as `namesContextMember`, without the computed read. */
export function isContextCallee(callee: unknown, access: OpContextAccess, member: string): boolean {
  return (
    isRecord(callee) && callee['computed'] !== true && namesContextMember(callee, access, member)
  );
}

/** What one file imports from core, read at its `Program` node and asked about the nodes below it. */
export interface CoreImports {
  /** Reads the imports of a file and forgets those of the one before. */
  read(program: Node): void;
  /** Local names of the named value imports. */
  names(): CoreNames;
  /** The core export a callee names: a bare alias or a namespace member. */
  memberOf(callee: unknown): string | undefined;
  /** True when `callee` names core export `member` and still resolves to its import. */
  isImported(callee: unknown, member: string): boolean;
  /** True for a callee that is itself `airlock(...)`, or an identifier listed in `constants`. */
  isLocalAirlock(callee: NodeRecord, constants: ReadonlySet<string>): boolean;
}

/** The core imports of the files a rule instance visits. */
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
    isLocalAirlock: (callee, constants) =>
      callee['type'] === 'CallExpression'
        ? memberOf(callee['callee']) === 'airlock'
        : callee['type'] === 'Identifier' && constants.has(String(callee['name'])),
  };
}
