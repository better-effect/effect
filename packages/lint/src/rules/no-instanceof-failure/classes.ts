import type { Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../../kit/better-effect-imports.ts';
import { taggedHeritage } from '../../kit/failure-tag.ts';
import { listOf } from '../../kit/node-guards.ts';

export const TIMEOUT_TAG = 'TimeoutLimitError';

export interface FailureClass {
  readonly tag: string | undefined;
  readonly derived: boolean;
}

function classId(node: NodeRecord): string | undefined {
  const id = node['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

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
    const first: unknown = listOf(args)[0];
    found.set(name, { tag: stringTextOf(first), derived: false });
  }
}

function addDerived(found: Map<string, FailureClass>, cls: NodeRecord, program: Node): boolean {
  const name = classId(cls);
  const base = cls['superClass'];
  if (name === undefined || found.get(name)?.derived === true) return false;
  if (!isRecord(base) || base['type'] !== 'Identifier') return false;
  if (!found.has(String(base['name'])) || heritageOf(cls, program) !== undefined) return false;
  found.set(name, { tag: undefined, derived: true });
  return true;
}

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
