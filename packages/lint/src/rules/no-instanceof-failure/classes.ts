import type { Context, Node } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../../kit/better-effect-imports.ts';
import { failureBaseOf } from '../../kit/const-base.ts';
import type { BetterEffectImports, FailureBase } from '../../kit/const-base.ts';
import { listOf } from '../../kit/node-guards.ts';

export const TIMEOUT_TAG = 'TimeoutLimitError';

export interface FailureClass {
  readonly tag: string | undefined;
  readonly derived: boolean;
}

type BaseOf = (cls: NodeRecord) => FailureBase | undefined;

function classId(node: NodeRecord): string | undefined {
  const id = node['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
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
  baseOf: BaseOf,
): void {
  for (const cls of classes) {
    const name = classId(cls);
    const base = baseOf(cls);
    if (name === undefined || base === undefined) continue;
    const first: unknown = listOf(base.call['arguments'])[0];
    found.set(name, { tag: base.shared ? undefined : stringTextOf(first), derived: false });
  }
}

function addDerived(found: Map<string, FailureClass>, cls: NodeRecord, baseOf: BaseOf): boolean {
  const name = classId(cls);
  const base = cls['superClass'];
  if (name === undefined || found.get(name)?.derived === true) return false;
  if (!isRecord(base) || base['type'] !== 'Identifier') return false;
  if (!found.has(String(base['name'])) || baseOf(cls) !== undefined) return false;
  found.set(name, { tag: undefined, derived: true });
  return true;
}

export function failureClassesOf(
  context: Context,
  program: Node,
  timeoutNames: readonly string[],
  listed: readonly string[],
): ReadonlyMap<string, FailureClass> {
  const imports: BetterEffectImports = {
    names: betterEffectNames(program),
    namespaces: betterEffectNamespaces(program),
  };
  const baseOf: BaseOf = (cls) => failureBaseOf(context, cls, imports);
  const found = new Map<string, FailureClass>();
  for (const name of listed) found.set(name, { tag: undefined, derived: false });
  for (const local of timeoutNames) found.set(local, { tag: TIMEOUT_TAG, derived: false });
  const classes = declaredClasses(program);
  addTaggedClasses(found, classes, baseOf);
  let changed = true;
  while (changed) {
    changed = false;
    for (const cls of classes) {
      if (addDerived(found, cls, baseOf)) changed = true;
    }
  }
  return found;
}
