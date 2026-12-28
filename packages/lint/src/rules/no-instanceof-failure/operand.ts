import type { Scope } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';
import type { FailureClass } from './classes.ts';

function taggable(name: string, classes: ReadonlyMap<string, FailureClass>): boolean {
  const found = classes.get(name);
  return found !== undefined && !found.derived && found.tag !== undefined;
}

function isFailureType(type: unknown, classes: ReadonlyMap<string, FailureClass>): boolean {
  if (!isRecord(type)) return false;
  if (type['type'] === 'TSUnionType') {
    const members = type['types'];
    return (
      Array.isArray(members) &&
      members.length > 0 &&
      listOf(members).every((member) => isFailureType(member, classes))
    );
  }
  if (type['type'] !== 'TSTypeReference') return false;
  const typeName = type['typeName'];
  const args = type['typeArguments'] ?? type['typeParameters'];
  return (
    isRecord(typeName) &&
    typeName['type'] === 'Identifier' &&
    args === undefined &&
    taggable(String(typeName['name']), classes)
  );
}

interface BindingDef {
  readonly type?: unknown;
  readonly name?: unknown;
  readonly parent?: unknown;
}

function isValueDefinition(definition: { readonly type: string }): boolean {
  return definition.type !== 'Type';
}

function isTypedBindingKind(def: BindingDef | undefined): def is BindingDef {
  if (def === undefined || (def.type !== 'Parameter' && def.type !== 'Variable')) return false;
  if (def.type !== 'Variable') return true;
  const declaration = def.parent;
  return isRecord(declaration) && declaration['kind'] !== 'var';
}

function hasFailureAnnotation(
  def: BindingDef | undefined,
  classes: ReadonlyMap<string, FailureClass>,
): boolean {
  if (!isTypedBindingKind(def)) return false;
  const id: unknown = def.name;
  if (!isRecord(id) || id['type'] !== 'Identifier') return false;
  if (def.type === 'Parameter' && id['optional'] === true) return false;
  const annotation = id['typeAnnotation'];
  return isRecord(annotation) && isFailureType(annotation['typeAnnotation'], classes);
}

export function isTypedFailureOperand(
  scope: Scope | null,
  name: string,
  classes: ReadonlyMap<string, FailureClass>,
): boolean {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable?.defs.some(isValueDefinition) === true) {
      const definition = variable.defs.find(isValueDefinition);
      return hasFailureAnnotation(definition, classes);
    }
    current = current.upper;
  }
  return false;
}

const TIGHT_PARENTS: ReadonlySet<string> = new Set([
  'BinaryExpression',
  'UnaryExpression',
  'MemberExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'AwaitExpression',
  'CallExpression',
]);

export function needsParens(parent: NodeRecord | undefined, comparison: NodeRecord): boolean {
  if (parent === undefined || !TIGHT_PARENTS.has(String(parent['type']))) return false;
  return !(parent['type'] === 'CallExpression' && parent['callee'] !== comparison);
}
