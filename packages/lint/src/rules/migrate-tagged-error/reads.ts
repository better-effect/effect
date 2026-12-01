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

/** Name of the type a parameter is annotated with (`p: Type`), if it is a plain type reference. */
function annotatedTypeName(param: NodeRecord): string | undefined {
  const annotation = isRecord(param['typeAnnotation'])
    ? param['typeAnnotation']['typeAnnotation']
    : undefined;
  const typeName =
    isRecord(annotation) && annotation['type'] === 'TSTypeReference'
      ? annotation['typeName']
      : undefined;
  return isRecord(typeName) && typeof typeName['name'] === 'string' ? typeName['name'] : undefined;
}

/** True when the first parameter named `name` that encloses `node` is annotated with a failure class of the file. */
function isAnnotatedParam(node: NodeRecord, name: string, scope: FailureScope): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    const param = isFunctionNode(ancestor) ? paramNamed(ancestor, name) : undefined;
    if (param !== undefined) {
      const typeName = annotatedTypeName(param);
      return typeName !== undefined && scope.classes.has(typeName);
    }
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
