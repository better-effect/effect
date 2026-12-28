import type { Context, Node, Scope } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../../kit/better-effect-imports.ts';
import { failureBaseOf, isValueDefinition, valueVariable } from '../../kit/const-base.ts';
import type { BetterEffectImports, FailureBase } from '../../kit/const-base.ts';
import { scopeOf } from '../../kit/imports.ts';
import { nodeKey } from '../../kit/local-binding.ts';
import { listOf, visibleVariable } from '../../kit/node-guards.ts';

export const TIMEOUT_TAG = 'TimeoutLimitError';

export interface FailureClass {
  readonly tag: string | undefined;
  readonly derived: boolean;
}

export interface FailureClasses {
  readonly at: (scope: Scope | null, name: string) => FailureClass | undefined;
  readonly visibleFrom: (scope: Scope | null) => ReadonlyMap<string, FailureClass>;
}

type BaseOf = (cls: NodeRecord) => FailureBase | undefined;

interface Registry {
  readonly listed: ReadonlyMap<string, FailureClass>;
  readonly imported: ReadonlyMap<string, FailureClass>;
  readonly declared: Map<string, FailureClass>;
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

function isImportDefinition(definition: { readonly type: string }): boolean {
  return definition.type === 'ImportBinding';
}

function isTypeName(scope: Scope | null, name: string): boolean {
  const nearest = visibleVariable(scope, name);
  if (nearest === undefined || nearest.defs.length === 0) return false;
  return !nearest.defs.some(isValueDefinition);
}

function classAt(
  { listed, imported, declared }: Registry,
  scope: Scope | null,
  name: string,
): FailureClass | undefined {
  const variable = valueVariable(scope, name);
  if (variable === undefined) return listed.get(name);
  const node: unknown = variable.defs.find(({ type }) => type === 'ClassName')?.node;
  if (isRecord(node)) return declared.get(nodeKey(node));
  return variable.defs.some(isImportDefinition) ? imported.get(name) : undefined;
}

function addTaggedClasses(
  { declared }: Registry,
  classes: readonly NodeRecord[],
  baseOf: BaseOf,
): void {
  for (const cls of classes) {
    const base = baseOf(cls);
    if (base === undefined) continue;
    const first: unknown = listOf(base.call['arguments'])[0];
    const tag = base.shared ? undefined : stringTextOf(first);
    declared.set(nodeKey(cls), { tag, derived: false });
  }
}

function addDerived(
  context: Context,
  registry: Registry,
  cls: NodeRecord,
  baseOf: BaseOf,
): boolean {
  const key = nodeKey(cls);
  const base = cls['superClass'];
  if (registry.declared.get(key)?.derived === true) return false;
  if (!isRecord(base) || base['type'] !== 'Identifier') return false;
  const parent = classAt(registry, scopeOf(context, base), String(base['name']));
  if (parent === undefined || baseOf(cls) !== undefined) return false;
  registry.declared.set(key, { tag: undefined, derived: true });
  return true;
}

function registryOf(timeoutNames: readonly string[], listed: readonly string[]): Registry {
  const plain: FailureClass = { tag: undefined, derived: false };
  const timeout: FailureClass = { tag: TIMEOUT_TAG, derived: false };
  const configured = new Map(listed.map((name) => [name, plain]));
  const imported = new Map([
    ...configured,
    ...timeoutNames.map((name) => [name, timeout] as const),
  ]);
  return { listed: configured, imported, declared: new Map() };
}

function visibleClasses(
  registry: Registry,
  names: ReadonlySet<string>,
  scope: Scope | null,
): ReadonlyMap<string, FailureClass> {
  const found = new Map<string, FailureClass>();
  for (const name of names) {
    const visible = isTypeName(scope, name) ? undefined : classAt(registry, scope, name);
    if (visible !== undefined) found.set(name, visible);
  }
  return found;
}

export function failureClassesOf(
  context: Context,
  program: Node,
  timeoutNames: readonly string[],
  listed: readonly string[],
): FailureClasses {
  const imports: BetterEffectImports = {
    names: betterEffectNames(program),
    namespaces: betterEffectNamespaces(program),
  };
  const baseOf: BaseOf = (cls) => failureBaseOf(context, cls, imports);
  const registry = registryOf(timeoutNames, listed);
  const classes = declaredClasses(program);
  addTaggedClasses(registry, classes, baseOf);
  let changed = true;
  while (changed) {
    changed = false;
    for (const cls of classes) {
      if (addDerived(context, registry, cls, baseOf)) changed = true;
    }
  }
  const ids = classes.map((cls) => cls['id']).filter(isRecord);
  const names = new Set([...registry.imported.keys(), ...ids.map((id) => String(id['name']))]);
  return {
    at: (scope, name) => classAt(registry, scope, name),
    visibleFrom: (scope) => visibleClasses(registry, names, scope),
  };
}
