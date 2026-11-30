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

const TAGGED = 'Tagged';

function isEffectData(node: unknown, member: string, bindings: FailureScope['bindings']): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] !== 'MemberExpression' && node['type'] !== 'Identifier') return false;
  const used = resolveEffectMember(node as unknown as Node, bindings);
  return used?.module === 'Data' && used.member === member;
}

/** True for a call of core `Tagged`, imported or written bare (a file that is not migrated yet has no import). */
function isTaggedCall(callee: unknown, names: CoreNames): boolean {
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier' && isEmitted(callee['name'], TAGGED)) return true;
  return coreExportOf(callee, names) === TAGGED;
}

/** True when the class extends `Data.TaggedError(..)`, `Data.Error` or core `Tagged(..)` (with or without the trailing call). */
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
    const cls = classOf(statement);
    const name = cls === undefined ? undefined : classNameOf(cls);
    if (cls !== undefined && name !== undefined && isFailureClass(cls, bindings, names)) {
      found.add(name);
      continue;
    }
    const inner =
      isRecord(statement) && statement['type'] === 'ExportNamedDeclaration'
        ? statement['declaration']
        : statement;
    if (!isRecord(inner) || inner['type'] !== 'VariableDeclaration') continue;
    for (const declarator of Array.isArray(inner['declarations'])
      ? (inner['declarations'] as readonly unknown[])
      : []) {
      if (!isRecord(declarator)) continue;
      const init = declarator['init'];
      const id = declarator['id'];
      if (
        isRecord(init) &&
        init['type'] === 'ClassExpression' &&
        isRecord(id) &&
        typeof id['name'] === 'string' &&
        isFailureClass(init, bindings, names)
      ) {
        found.add(id['name']);
      }
    }
  }
  return found;
}

/** True for `<name> instanceof C` where `C` is a failure class of the file; a `&&` chain counts. */
function isInstanceTest(test: unknown, name: string, scope: FailureScope): boolean {
  if (!isRecord(test)) return false;
  if (test['type'] === 'LogicalExpression' && test['operator'] === '&&') {
    return isInstanceTest(test['left'], name, scope) || isInstanceTest(test['right'], name, scope);
  }
  if (test['type'] !== 'BinaryExpression' || test['operator'] !== 'instanceof') return false;
  const { left, right } = test;
  return (
    isRecord(left) &&
    left['type'] === 'Identifier' &&
    left['name'] === name &&
    isRecord(right) &&
    right['type'] === 'Identifier' &&
    typeof right['name'] === 'string' &&
    scope.classes.has(right['name'])
  );
}

/** True when the first parameter named `name` that encloses `node` is annotated with a failure class of the file. */
function isAnnotatedParam(node: NodeRecord, name: string, scope: FailureScope): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined) {
    if (isFunctionNode(ancestor)) {
      const params: readonly unknown[] = Array.isArray(ancestor['params'])
        ? (ancestor['params'] as readonly unknown[])
        : [];
      for (const param of params) {
        if (!isRecord(param) || param['name'] !== name) continue;
        const annotation = isRecord(param['typeAnnotation'])
          ? param['typeAnnotation']['typeAnnotation']
          : undefined;
        const typeName =
          isRecord(annotation) && annotation['type'] === 'TSTypeReference'
            ? annotation['typeName']
            : undefined;
        return (
          isRecord(typeName) &&
          typeof typeName['name'] === 'string' &&
          scope.classes.has(typeName['name'])
        );
      }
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
