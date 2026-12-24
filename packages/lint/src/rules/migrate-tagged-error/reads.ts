import type { Node } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asRecord, isHostNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreExportOf, isFunctionNode } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { inGuardedBranch, isFailureValue } from '../../kit/failure-provenance.ts';
import { listOf } from '../../kit/node-guards.ts';
import { isCatchHandlerParam } from './handlers.ts';

export interface FailureScope {
  readonly classes: ReadonlySet<string>;

  readonly types: ReadonlySet<string>;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly names: CoreNames;
}

const NAMED_ERROR = 'NamedError';

const OLD_NAME = 'Tagged';

function isEffectData(node: unknown, member: string, bindings: FailureScope['bindings']): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] !== 'MemberExpression' && node['type'] !== 'Identifier') return false;
  if (!isHostNode(node)) return false;
  const used = resolveEffectMember(node, bindings);
  return used?.module === 'Data' && used.member === member;
}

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
  const declarations = Array.isArray(inner['declarations']) ? listOf(inner['declarations']) : [];
  return declarations
    .map((declarator) => constFailureName(declarator, bindings, names))
    .filter((name): name is string => name !== undefined);
}

export function failureClassNames(
  program: Node,
  bindings: FailureScope['bindings'],
  names: CoreNames,
): ReadonlySet<string> {
  const found = new Set<string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of listOf(body)) {
    const declared = declaredFailureName(statement, bindings, names);
    if (declared !== undefined) found.add(declared);
    else for (const name of constFailureNames(statement, bindings, names)) found.add(name);
  }
  return found;
}

function isIdentifierNamed(node: unknown, name: string): boolean {
  return isRecord(node) && node['type'] === 'Identifier' && node['name'] === name;
}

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

function isInstanceTest(test: unknown, name: string, scope: FailureScope): boolean {
  if (!isRecord(test)) return false;
  if (test['type'] === 'LogicalExpression' && test['operator'] === '&&') {
    return isInstanceTest(test['left'], name, scope) || isInstanceTest(test['right'], name, scope);
  }
  return isInstanceOfClass(test, name, scope);
}

function paramNamed(fn: NodeRecord, name: string): NodeRecord | undefined {
  const params: readonly unknown[] = Array.isArray(fn['params']) ? listOf(fn['params']) : [];
  for (const param of params) {
    if (isRecord(param) && param['name'] === name) return param;
  }
  return undefined;
}

function referenceName(type: unknown): string | undefined {
  const typeName =
    isRecord(type) && type['type'] === 'TSTypeReference' ? type['typeName'] : undefined;
  return isRecord(typeName) && typeof typeName['name'] === 'string' ? typeName['name'] : undefined;
}

function isFailureType(type: unknown, known: ReadonlySet<string>): boolean {
  if (isRecord(type) && type['type'] === 'TSUnionType') {
    const members: readonly unknown[] = Array.isArray(type['types']) ? listOf(type['types']) : [];
    return members.length > 0 && members.every((member) => isFailureType(member, known));
  }
  const name = referenceName(type);
  return name !== undefined && known.has(name);
}

function plainAliases(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  const statements: readonly unknown[] = Array.isArray(body) ? listOf(body) : [];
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

function typeParameterNames(node: NodeRecord): readonly string[] {
  const typeParameters = node['typeParameters'];
  const params = isRecord(typeParameters) ? typeParameters['params'] : undefined;
  const names: string[] = [];
  for (const param of Array.isArray(params) ? listOf(params) : []) {
    const name = isRecord(param) ? param['name'] : undefined;
    const id = isRecord(name) ? name['name'] : name;
    if (typeof id === 'string') names.push(id);
  }
  return names;
}

function declaredTypeNames(node: NodeRecord): readonly string[] {
  const body = node['type'] === 'BlockStatement' ? node['body'] : undefined;
  const names: string[] = [];
  for (const statement of Array.isArray(body) ? listOf(body) : []) {
    if (!isRecord(statement)) continue;
    const id = statement['id'];
    const declares =
      statement['type'] === 'TSTypeAliasDeclaration' ||
      statement['type'] === 'TSInterfaceDeclaration';
    if (declares && isRecord(id) && typeof id['name'] === 'string') names.push(id['name']);
  }
  return names;
}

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

function isAnnotatedFailure(param: NodeRecord, scope: FailureScope): boolean {
  const annotation = param['typeAnnotation'];
  if (!isRecord(annotation)) return false;
  const hidden = localTypeNames(param);
  const known = new Set([...scope.types].filter((name) => !hidden.has(name)));
  return isFailureType(annotation['typeAnnotation'], known);
}

function isAnnotatedParam(node: NodeRecord, name: string, scope: FailureScope): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    const param = isFunctionNode(ancestor) ? paramNamed(ancestor, name) : undefined;
    if (param !== undefined) return isAnnotatedFailure(param, scope);
    ancestor = parentOf(ancestor);
  }
  return false;
}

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

function isSameFileFailure(object: NodeRecord, scope: FailureScope): boolean {
  if (object['type'] === 'ThisExpression') return isFailureThis(object, scope);
  if (object['type'] !== 'Identifier' || typeof object['name'] !== 'string') return false;
  const name = object['name'];
  return (
    isAnnotatedParam(object, name, scope) ||
    isCatchHandlerParam(object, scope.bindings, scope.names) ||
    inGuardedBranch(object, (test) => isInstanceTest(test, name, scope))
  );
}

export function isProvenFailure(object: unknown, scope: FailureScope): boolean {
  return (
    isRecord(object) && (isFailureValue(object, scope.names) || isSameFileFailure(object, scope))
  );
}
