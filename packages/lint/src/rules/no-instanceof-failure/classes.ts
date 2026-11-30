import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces, isBeCall } from '../../kit/be-imports.ts';

/** Tag of the core `Timeout` failure. */
export const TIMEOUT_TAG = 'Timeout';

/** A failure class the rule recognises by name. */
export interface FailureClass {
  /** The tag string, or undefined when it is unknown (non-literal `Tagged` argument, option-listed name, derived class). */
  readonly tag: string | undefined;
  /** True for a class that extends another failure class of the file. */
  readonly derived: boolean;
}

function classId(node: NodeRecord): string | undefined {
  const id = node['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

/** The `Tagged('T')` call of a class heritage: the heritage itself, or the callee of a call on it. */
function taggedHeritage(cls: NodeRecord, program: Node): NodeRecord | undefined {
  const names = betterEffectNames(program);
  const namespaces = betterEffectNamespaces(program);
  const superClass = cls['superClass'];
  if (!isRecord(superClass) || superClass['type'] !== 'CallExpression') return undefined;
  if (isBeCall(superClass, names, namespaces, 'core', 'Tagged')) return superClass;
  const inner = superClass['callee'];
  return isRecord(inner) && isBeCall(inner, names, namespaces, 'core', 'Tagged')
    ? inner
    : undefined;
}

function declaredClasses(program: Node): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'ClassDeclaration') found.push(node);
    for (const child of childNodes(node)) visit(child);
  };
  visit(asRecord(program));
  return found;
}

/**
 * Failure classes visible by name in the file: classes on core `Tagged`, classes derived from them, core
 * `Timeout` (by its local name) and the identifiers the option lists.
 */
export function failureClassesOf(
  program: Node,
  timeoutNames: readonly string[],
  listed: readonly string[],
): ReadonlyMap<string, FailureClass> {
  const found = new Map<string, FailureClass>();
  for (const name of listed) found.set(name, { tag: undefined, derived: false });
  for (const local of timeoutNames) found.set(local, { tag: TIMEOUT_TAG, derived: false });
  const classes = declaredClasses(program);
  for (const cls of classes) {
    const name = classId(cls);
    const call = taggedHeritage(cls, program);
    if (name === undefined || call === undefined) continue;
    const args = call['arguments'];
    const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
    found.set(name, { tag: stringTextOf(first), derived: false });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const cls of classes) {
      const name = classId(cls);
      const base = cls['superClass'];
      if (name === undefined || found.get(name)?.derived === true) continue;
      if (!isRecord(base) || base['type'] !== 'Identifier') continue;
      if (!found.has(String(base['name'])) || taggedHeritage(cls, program) !== undefined) continue;
      found.set(name, { tag: undefined, derived: true });
      changed = true;
    }
  }
  return found;
}
