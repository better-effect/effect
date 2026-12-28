import type { Context, Scope } from '@oxlint/plugins';
import { descendantNodes, identifierName, isRecord, nodesOf, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import type { BeName } from './better-effect-imports.ts';
import type { ScopeVariable } from './core-callee.ts';
import { isNamedErrorCall, taggedHeritage } from './failure-tag.ts';
import { isImportedCallee, scopeOf } from './imports.ts';

export interface BetterEffectImports {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

export interface ConstBase {
  readonly call: NodeRecord;
  readonly literals: readonly NodeRecord[];
  readonly shared: boolean;
}

export interface FailureBase extends ConstBase {
  readonly heldAt: NodeRecord | undefined;
}

function isObjectFreeze(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    identifierName(callee['object']) === 'Object' &&
    identifierName(callee['property']) === 'freeze'
  );
}

function wrappedBy(node: NodeRecord): NodeRecord | undefined {
  if (node['type'] === 'TSInstantiationExpression') {
    return isRecord(node['expression']) ? node['expression'] : undefined;
  }
  if (node['type'] !== 'CallExpression' || !isObjectFreeze(node['callee'])) return undefined;
  return nodesOf(node['arguments']).at(0);
}

function unwrapped(node: NodeRecord): NodeRecord {
  const inner = wrappedBy(node);
  return inner === undefined ? node : unwrapped(inner);
}

function valueVariable(scope: Scope | null, name: string): ScopeVariable | undefined {
  for (let current = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable?.defs.some(isValueDefinition) === true) return variable;
  }
  return undefined;
}

function isValueDefinition(definition: { readonly type: string }): boolean {
  return definition.type !== 'Type';
}

function constDefinition(variable: ScopeVariable) {
  return variable.defs.find((definition) => {
    if (definition.type !== 'Variable') return false;
    const declaration: unknown = definition.parent;
    return isRecord(declaration) && declaration['kind'] === 'const';
  });
}

function constInitOf(variable: ScopeVariable): NodeRecord | undefined {
  const definition = constDefinition(variable);
  if (definition === undefined) return undefined;
  const declaration: unknown = definition.parent;
  const declarator: unknown = definition.node;
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  if (!isRecord(declarator) || identifierName(declarator['id']) === undefined) return undefined;
  return isRecord(declarator['init']) ? declarator['init'] : undefined;
}

function literalArgumentsOf(variable: ScopeVariable): readonly NodeRecord[] {
  const name: unknown = constDefinition(variable)?.name;
  const annotation = isRecord(name) ? name['typeAnnotation'] : undefined;
  if (!isRecord(annotation)) return [];
  return descendantNodes(annotation)
    .filter((node) => node['type'] === 'TSTypeParameterInstantiation')
    .flatMap((node) => nodesOf(node['params']))
    .filter((type) => type['type'] === 'TSLiteralType')
    .flatMap((type) => nodesOf([type['literal']]));
}

function isExported(variable: ScopeVariable): boolean {
  const declaration: unknown = constDefinition(variable)?.parent;
  return isRecord(declaration) && parentOf(declaration)?.['type'] === 'ExportNamedDeclaration';
}

export function constBaseOf(
  context: Context,
  base: NodeRecord,
  { names, namespaces }: BetterEffectImports,
): ConstBase | undefined {
  const variable = valueVariable(scopeOf(context, base), String(base['name']));
  const init = variable === undefined ? undefined : constInitOf(variable);
  if (variable === undefined || init === undefined) return undefined;
  const call = unwrapped(init);
  if (!isNamedErrorCall(call, names, namespaces)) return undefined;
  const reads = variable.references.filter((reference) => reference.isRead());
  return {
    call,
    literals: literalArgumentsOf(variable),
    shared: reads.length > 1 || isExported(variable),
  };
}

function isImportedFactory(context: Context, call: NodeRecord): boolean {
  const callee = call['callee'];
  return isRecord(callee) && isImportedCallee(context, callee);
}

function isGlobalFreeze(context: Context, callee: unknown): boolean {
  if (!isRecord(callee) || callee['computed'] === true) return false;
  const object = callee['object'];
  if (!isRecord(object)) return false;
  return valueVariable(scopeOf(context, object), 'Object') === undefined;
}

function hasTrustedWrappers(context: Context, node: NodeRecord): boolean {
  const inner = wrappedBy(node);
  if (inner === undefined) return true;
  if (node['type'] === 'CallExpression' && !isGlobalFreeze(context, node['callee'])) return false;
  return hasTrustedWrappers(context, inner);
}

function isTrustedHolder(context: Context, base: NodeRecord): boolean {
  const variable = valueVariable(scopeOf(context, base), String(base['name']));
  const init = variable === undefined ? undefined : constInitOf(variable);
  return init !== undefined && hasTrustedWrappers(context, init);
}

export function failureBaseOf(
  context: Context,
  cls: NodeRecord,
  imports: BetterEffectImports,
): FailureBase | undefined {
  const call = taggedHeritage(cls, imports.names, imports.namespaces);
  if (call !== undefined) return { call, literals: [], shared: false, heldAt: undefined };
  const base = cls['superClass'];
  if (!isRecord(base) || identifierName(base) === undefined) return undefined;
  const held = constBaseOf(context, base, imports);
  if (held === undefined || !isImportedFactory(context, held.call)) return undefined;
  if (!isTrustedHolder(context, base)) return undefined;
  return { ...held, heldAt: base };
}
