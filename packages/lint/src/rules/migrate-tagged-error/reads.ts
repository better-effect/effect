import type { Node } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asRecord, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreExportOf, isFunctionNode } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { inGuardedBranch, isFailureValue } from '../../kit/failure-provenance.ts';

/** What the rule knows about one file: names of the failure classes it declares, and the bindings that tell Effect from core. */
export interface FailureScope {
  readonly classes: ReadonlySet<string>;
  /** The failure classes and the same-file type aliases whose every member is one of them (T-1596). */
  readonly types: ReadonlySet<string>;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly names: CoreNames;
}

const NAMED_ERROR = 'NamedError';
/** The old name of the factory; recognised for one release (DL-123). */
const OLD_NAME = 'Tagged';

function isEffectData(node: unknown, member: string, bindings: FailureScope['bindings']): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] !== 'MemberExpression' && node['type'] !== 'Identifier') return false;
  const used = resolveEffectMember(node as unknown as Node, bindings);
  return used?.module === 'Data' && used.member === member;
}

/** True for a call of core `NamedError` (or `Tagged`), imported or written bare (a file that is not migrated yet has no import). */
function isTaggedCall(callee: unknown, names: CoreNames): boolean {
  if (!isRecord(callee)) return false;
  if (
    callee['type'] === 'Identifier' &&
    (isEmitted(callee['name'], NAMED_ERROR) || isEmitted(callee['name'], OLD_NAME))
  )
    return true;
  const exported = coreExportOf(callee, names);
  return exported === NAMED_ERROR || exported === OLD_NAME;
}

/** True when the class extends `Data.TaggedError(..)`, `Data.Error` or core `NamedError(..)` (with or without the trailing call). */
export function isFailureClass(
  cls: NodeRecord,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): boolean {
  const base = cls['superClass'];
  if (!isRecord(base)) return false;
  if (base['type'] !== 'CallExpression') return isEffectData(base, 'Error', bindings);
  const callee = base['callee'];
  if (isEffectData(callee, 'TaggedError', bindings) || isTaggedCall(callee, names)) return true;
  return (
    isRecord(callee) && callee['type'] === 'CallExpression' && isTaggedCall(callee['callee'], names)
  );
}

function classOf(statement: unknown): NodeRecord | undefined {
  if (!isRecord(statement)) return undefined;
  const type = statement['type'];
  if (type === 'ClassDeclaration') return statement;
  if (type === 'ExportNamedDeclaration' || type === 'ExportDefaultDeclaration') {
    return classOf(statement['declaration']);
  }
  return undefined;
}

function classNameOf(cls: NodeRecord): string | undefined {
  const id = cls['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

/** Name of a top-level `class X` / `export class X` that is a failure class, else undefined. */
function declaredFailureName(
  statement: unknown,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): string | undefined {
  const cls = classOf(statement);
  const name = cls === undefined ? undefined : classNameOf(cls);
  return cls !== undefined && name !== undefined && isFailureClass(cls, bindings, names)
    ? name
    : undefined;
}

/** Name of `const X = class extends ..` when the class expression is a failure class, else undefined. */
function constFailureName(
  declarator: unknown,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): string | undefined {
  if (!isRecord(declarator)) return undefined;
  const init = declarator['init'];
  const id = declarator['id'];
  if (!isRecord(init) || init['type'] !== 'ClassExpression') return undefined;
  if (!isRecord(id) || typeof id['name'] !== 'string') return undefined;
  return isFailureClass(init, bindings, names) ? id['name'] : undefined;
}

/** Names of the failure classes among the declarators of a (possibly exported) `const` statement. */
function constFailureNames(
  statement: unknown,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): readonly string[] {
  const inner =
    isRecord(statement) && statement['type'] === 'ExportNamedDeclaration'
      ? statement['declaration']
      : statement;
  if (!isRecord(inner) || inner['type'] !== 'VariableDeclaration') return [];
  const declarations = Array.isArray(inner['declarations'])
    ? (inner['declarations'] as readonly unknown[])
    : [];
  return declarations
    .map((declarator) => constFailureName(declarator, bindings, names))
    .filter((name): name is string => name !== undefined);
}

/** Names of the failure classes declared at the top level of the file: `class X`, `export class X`, `const X = class ...`. */
export function failureClassNames(
  program: Node,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): ReadonlySet<string> {
  const found = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of body as readonly unknown[]) {
    const declared = declaredFailureName(statement, bindings, names);
    if (declared !== undefined) found.add(declared);
    else for (const name of constFailureNames(statement, bindings, names)) found.add(name);
  }
  return found;
}

/** True for an identifier node called `name`. */
function isIdentifierNamed(node: unknown, name: string): boolean {
  return isRecord(node) && node['type'] === 'Identifier' && node['name'] === name;
}

/** True for `<name> instanceof C` where `C` is a failure class of the file. */
function isInstanceOfClass(test: NodeRecord, name: string, scope: FailureScope): boolean {
  if (test['type'] !== 'BinaryExpression' || test['operator'] !== 'instanceof') return false;
  const { left, right } = test;
  return (
    isIdentifierNamed(left, name) &&
    isRecord(right) &&
    right['type'] === 'Identifier' &&
    typeof right['name'] === 'string' &&
    scope.classes.has(right['name'])
  );
}

/** True for `<name> instanceof C` where `C` is a failure class of the file; a `&&` chain counts. */
function isInstanceTest(test: unknown, name: string, scope: FailureScope): boolean {
  if (!isRecord(test)) return false;
  if (test['type'] === 'LogicalExpression' && test['operator'] === '&&') {
    return isInstanceTest(test['left'], name, scope) || isInstanceTest(test['right'], name, scope);
  }
  return isInstanceOfClass(test, name, scope);
}

/** The first parameter of `fn` called `name`, if any. */
function paramNamed(fn: NodeRecord, name: string): NodeRecord | undefined {
  const params: readonly unknown[] = Array.isArray(fn['params'])
    ? (fn['params'] as readonly unknown[])
    : [];
  for (const param of params) {
    if (isRecord(param) && param['name'] === name) return param;
  }
  return undefined;
}

/** Name of a plain type reference (`Type`, with or without type arguments), if `type` is one. */
function referenceName(type: unknown): string | undefined {
  const typeName =
    isRecord(type) && type['type'] === 'TSTypeReference' ? type['typeName'] : undefined;
  return isRecord(typeName) && typeof typeName['name'] === 'string' ? typeName['name'] : undefined;
}

/** True when `type` is a failure type: a name in `known`, or a union whose members all are. */
function isFailureType(type: unknown, known: ReadonlySet<string>): boolean {
  if (isRecord(type) && type['type'] === 'TSUnionType') {
    const members: readonly unknown[] = Array.isArray(type['types'])
      ? (type['types'] as readonly unknown[])
      : [];
    return members.length > 0 && members.every((member) => isFailureType(member, known));
  }
  const name = referenceName(type);
  return name !== undefined && known.has(name);
}

/** The `type X = ...` declarations at the top level of the file that have no type parameters. */
function plainAliases(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  const statements: readonly unknown[] = Array.isArray(body) ? (body as readonly unknown[]) : [];
  const found: NodeRecord[] = [];
  for (const statement of statements) {
    const inner =
      isRecord(statement) && statement['type'] === 'ExportNamedDeclaration'
        ? statement['declaration']
        : statement;
    if (
      isRecord(inner) &&
      inner['type'] === 'TSTypeAliasDeclaration' &&
      !isRecord(inner['typeParameters'])
    ) {
      found.push(inner);
    }
  }
  return found;
}

/**
 * Names of the failure classes plus the same-file type aliases that are unions of them (an alias of aliases counts,
 * in any order). An imported or generic alias is not seen through, so its name never joins.
 */
export function failureTypeNames(program: Node, classes: ReadonlySet<string>): ReadonlySet<string> {
  const types = new Set(classes);
  const aliases = plainAliases(program);
  for (let grew = true; grew;) {
    grew = false;
    for (const alias of aliases) {
      const id = alias['id'];
      const name = isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
      if (name === undefined || types.has(name) || !isFailureType(alias['typeAnnotation'], types)) {
        continue;
      }
      types.add(name);
      grew = true;
    }
  }
  return types;
}

/** The names of the `<T, U>` type parameters of `node`. */
function typeParameterNames(node: NodeRecord): readonly string[] {
  const typeParameters = node['typeParameters'];
  const params = isRecord(typeParameters) ? typeParameters['params'] : undefined;
  const names: string[] = [];
  for (const param of Array.isArray(params) ? (params as readonly unknown[]) : []) {
    const name = isRecord(param) ? param['name'] : undefined;
    const id = isRecord(name) ? name['name'] : name;
    if (typeof id === 'string') names.push(id);
  }
  return names;
}

/** The names of the local `type` and `interface` declarations directly in a block. */
function declaredTypeNames(node: NodeRecord): readonly string[] {
  const body = node['type'] === 'BlockStatement' ? node['body'] : undefined;
  const names: string[] = [];
  for (const statement of Array.isArray(body) ? (body as readonly unknown[]) : []) {
    if (!isRecord(statement)) continue;
    const id = statement['id'];
    const declares =
      statement['type'] === 'TSTypeAliasDeclaration' ||
      statement['type'] === 'TSInterfaceDeclaration';
    if (declares && isRecord(id) && typeof id['name'] === 'string') names.push(id['name']);
  }
  return names;
}

/** Type names declared below the top level of the file (local aliases, interfaces, type parameters) that enclose `node`. */
function localTypeNames(node: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  let ancestor = parentOf(node);
  while (ancestor !== undefined && ancestor['type'] !== 'Program') {
    for (const name of [...typeParameterNames(ancestor), ...declaredTypeNames(ancestor)]) {
      names.add(name);
    }
    ancestor = parentOf(ancestor);
  }
  return names;
}

/** True when the type annotation of `param` is a failure type of the file; a local type of the same name hides it. */
function isAnnotatedFailure(param: NodeRecord, scope: FailureScope): boolean {
  const annotation = param['typeAnnotation'];
  if (!isRecord(annotation)) return false;
  const hidden = localTypeNames(param);
  const known = new Set([...scope.types].filter((name) => !hidden.has(name)));
  return isFailureType(annotation['typeAnnotation'], known);
}

/** True when the first parameter named `name` that encloses `node` is annotated with a failure class, a union of them or an alias of one (T-1596). */
function isAnnotatedParam(node: NodeRecord, name: string, scope: FailureScope): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    const param = isFunctionNode(ancestor) ? paramNamed(ancestor, name) : undefined;
    if (param !== undefined) return isAnnotatedFailure(param, scope);
    ancestor = parentOf(ancestor);
  }
  return false;
}

/** True for `this` read in an instance method (or accessor, or arrow inside one) of a failure class of the file. */
function isFailureThis(node: NodeRecord, scope: FailureScope): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    if (ancestor['type'] === 'ClassBody') {
      const owner = parentOf(ancestor);
      return owner !== undefined && isFailureClass(owner, scope.bindings, scope.names);
    }
    if (ancestor['type'] === 'FunctionDeclaration') return false;
    if (ancestor['type'] === 'FunctionExpression') {
      const method = parentOf(ancestor);
      if (method?.['type'] !== 'MethodDefinition' || method['static'] === true) return false;
    }
    ancestor = parentOf(ancestor);
  }
  return false;
}

/** True when `object` is certain to be an error of a failure class declared in this file. */
function isSameFileFailure(object: NodeRecord, scope: FailureScope): boolean {
  if (object['type'] === 'ThisExpression') return isFailureThis(object, scope);
  if (object['type'] !== 'Identifier' || typeof object['name'] !== 'string') return false;
  const name = object['name'];
  return (
    isAnnotatedParam(object, name, scope) ||
    inGuardedBranch(object, (test) => isInstanceTest(test, name, scope))
  );
}

/** True when `object` is certain to be a failure value: same-file failure class instance, `recover` handler parameter or `.error` of a failed outcome. */
export function isProvenFailure(object: unknown, scope: FailureScope): boolean {
  return (
    isRecord(object) && (isFailureValue(object, scope.names) || isSameFileFailure(object, scope))
  );
}
