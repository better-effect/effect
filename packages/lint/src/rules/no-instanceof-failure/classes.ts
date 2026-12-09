import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../../kit/better-effect-imports.ts';
import { taggedHeritage } from '../../kit/failure-tag.ts';

/** Tag of the core `TimeoutLimitError` failure. */
export const TIMEOUT_TAG = 'TimeoutLimitError';

/** A failure class the rule recognises by name. */
export interface FailureClass {
  /** The tag string, or undefined when it is unknown (non-literal `NamedError` argument, option-listed name, derived class). */
  readonly tag: string | undefined;
  /** True for a class that extends another failure class of the file. */
  readonly derived: boolean;
}

function classId(node: NodeRecord): string | undefined {
  const id = node['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

/** The `NamedError('T')` call of a class heritage (either form), through the kit recogniser. */
function heritageOf(cls: NodeRecord, program: Node): NodeRecord | undefined {
  return taggedHeritage(cls, betterEffectNames(program), betterEffectNamespaces(program));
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

/** Records the classes whose heritage is a core `NamedError(...)` call, with their literal tag. */
function addTaggedClasses(
  found: Map<string, FailureClass>,
  classes: readonly NodeRecord[],
  program: Node,
): void {
  for (const cls of classes) {
    const name = classId(cls);
    const call = heritageOf(cls, program);
    if (name === undefined || call === undefined) continue;
    const args = call['arguments'];
    const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
    found.set(name, { tag: stringTextOf(first), derived: false });
  }
}

/** Records `cls` as derived when it extends a known failure class and is not itself tagged; true when added. */
function addDerived(found: Map<string, FailureClass>, cls: NodeRecord, program: Node): boolean {
  const name = classId(cls);
  const base = cls['superClass'];
  if (name === undefined || found.get(name)?.derived === true) return false;
  if (!isRecord(base) || base['type'] !== 'Identifier') return false;
  if (!found.has(String(base['name'])) || heritageOf(cls, program) !== undefined) return false;
  found.set(name, { tag: undefined, derived: true });
  return true;
}

/**
 * Failure classes visible by name in the file: classes on core `NamedError`, classes derived from them, core
 * `TimeoutLimitError` (by its local name) and the identifiers the option lists.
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
  addTaggedClasses(found, classes, program);
  let changed = true;
  while (changed) {
    changed = false;
    for (const cls of classes) {
      if (addDerived(found, cls, program)) changed = true;
    }
  }
  return found;
}
