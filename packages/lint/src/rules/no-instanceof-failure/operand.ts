import { isArray } from '@better-effect/kernel/guards';
import type { Scope } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { FailureClass } from './classes.ts';

/** True when `reference` names a class whose tag is known and which is not derived. */
function taggable(name: string, classes: ReadonlyMap<string, FailureClass>): boolean {
  const found = classes.get(name);
  return found !== undefined && !found.derived && found.tag !== undefined;
}

/** True for a type annotation that is a failure class (with a known tag) or a union of them. */
function isFailureType(type: unknown, classes: ReadonlyMap<string, FailureClass>): boolean {
  if (!isRecord(type)) return false;
  if (type['type'] === 'TSUnionType') {
    const members = type['types'];
    return (
      isArray(members) &&
      members.length > 0 &&
      members.every((member) => isFailureType(member, classes))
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

/** True when a binding definition is a parameter or a non-`var` variable. */
function isTypedBindingKind(def: BindingDef | undefined): def is BindingDef {
  if (def === undefined || (def.type !== 'Parameter' && def.type !== 'Variable')) return false;
  if (def.type !== 'Variable') return true;
  const declaration = def.parent;
  return isRecord(declaration) && declaration['kind'] !== 'var';
}

/** True when the binding's identifier carries a failure-class type annotation. */
function hasFailureAnnotation(
  def: BindingDef | undefined,
  classes: ReadonlyMap<string, FailureClass>,
): boolean {
  if (!isTypedBindingKind(def)) return false;
  const id: unknown = def.name;
  if (!isRecord(id) || id['type'] !== 'Identifier') return false;
  const annotation = id['typeAnnotation'];
  return isRecord(annotation) && isFailureType(annotation['typeAnnotation'], classes);
}

/**
 * True when the identifier is bound to a parameter or a `const` / `let` whose type annotation is a failure class
 * or a union of them (so reading its tag compiles).
 */
export function isTypedFailureOperand(
  scope: Scope | null,
  name: string,
  classes: ReadonlyMap<string, FailureClass>,
): boolean {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) {
      return hasFailureAnnotation(variable.defs[0], classes);
    }
    current = current.upper;
  }
  return false;
}

/** Node types that need parentheses around a comparison that replaces an `instanceof`. */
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

/** True when a replacement comparison must be parenthesised inside `parent`. */
export function needsParens(parent: NodeRecord | undefined, comparison: NodeRecord): boolean {
  if (parent === undefined || !TIGHT_PARENTS.has(String(parent['type']))) return false;
  // As a call argument the comparison stands alone.
  return !(parent['type'] === 'CallExpression' && parent['callee'] !== comparison);
}
