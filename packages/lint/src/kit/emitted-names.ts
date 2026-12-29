import type { Scope, SourceCode, Variable } from '@oxlint/plugins';
import { identifierName, isRecord, nameOrValueOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { declaredVariablesAt, listOf, scopeAt } from './node-guards.ts';
import { importDeclarations, importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const ALIAS_SUFFIX = 'Op';
const TYPE_DEFINITIONS: ReadonlySet<string> = new Set(['Type']);

export function declaredNames(sourceCode: SourceCode): ReadonlySet<string> {
  const names = new Set<string>();
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) {
      if (variable.defs.length > 0) names.add(variable.name);
    }
  }
  return names;
}

function importedLocal(
  sourceCode: SourceCode,
  name: string,
  accepts: (local: string) => boolean,
): string | undefined {
  for (const [local, entry] of importedNames(sourceCode.ast)) {
    if (entry.imported !== name || !entry.source.startsWith(BETTER_EFFECT_SCOPE)) continue;
    if (accepts(local)) return local;
  }
  return undefined;
}

export function emittedName(sourceCode: SourceCode, name: string): string {
  return importedLocal(sourceCode, name, () => true) ?? freshLocal(sourceCode, name);
}

function freshLocal(sourceCode: SourceCode, name: string): string {
  const declared = declaredNames(sourceCode);
  if (!declared.has(name)) return name;
  let alias = `${name}${ALIAS_SUFFIX}`;
  for (let counter = 2; declared.has(alias); counter += 1) {
    alias = `${name}${ALIAS_SUFFIX}${String(counter)}`;
  }
  return alias;
}

export function aliasBase(alias: string): string | undefined {
  const match = /^([A-Za-z_$][\w$]*?)Op\d*$/.exec(alias);
  return match?.[1];
}

export function isEmitted(name: unknown, base: string): boolean {
  return name === base || (typeof name === 'string' && aliasBase(name) === base);
}

type ImportStatus = 'unbound' | 'value' | 'type' | 'other';

interface ImportBindingInfo {
  readonly imported: string;
  readonly source: string;
  readonly typeOnly: boolean;
}

function importBindingInfo(variable: Variable): ImportBindingInfo | undefined {
  const definition = variable.defs.find((entry) => entry.type === 'ImportBinding');
  if (definition === undefined) return undefined;
  const specifier: unknown = definition.node;
  const declaration: unknown = definition.parent;
  if (
    !isRecord(specifier) ||
    specifier['type'] !== 'ImportSpecifier' ||
    !isRecord(declaration) ||
    declaration['type'] !== 'ImportDeclaration'
  ) {
    return undefined;
  }
  const imported = nameOrValueOf(specifier['imported']);
  const source = isRecord(declaration['source']) ? nameOrValueOf(declaration['source']) : undefined;
  if (imported === undefined || source === undefined) return undefined;
  return { imported, source, typeOnly: isTypeOnly(specifier, declaration) };
}

function isTypeOnly(specifier: NodeRecord, declaration: NodeRecord): boolean {
  return specifier['importKind'] === 'type' || declaration['importKind'] === 'type';
}

function typeOnlyLocals(sourceCode: SourceCode): ReadonlySet<string> {
  const found = new Set<string>();
  for (const declaration of importDeclarations(sourceCode.ast)) {
    const specifiers = declaration['specifiers'];
    if (!Array.isArray(specifiers)) continue;
    for (const specifier of listOf(specifiers)) {
      if (!isRecord(specifier) || !isTypeOnly(specifier, declaration)) continue;
      const local = nameOrValueOf(specifier['local']);
      if (local !== undefined) found.add(local);
    }
  }
  return found;
}

function nodeRange(value: unknown): readonly [number, number] | undefined {
  if (!isRecord(value)) return undefined;
  const range = rangeOf(value);
  return Number.isFinite(range[0]) && Number.isFinite(range[1]) ? range : undefined;
}

function rangeContains(outer: unknown, inner: unknown): boolean {
  const outerRange = nodeRange(outer);
  const innerRange = nodeRange(inner);
  return (
    outerRange !== undefined &&
    innerRange !== undefined &&
    outerRange[0] <= innerRange[0] &&
    innerRange[1] <= outerRange[1]
  );
}

function isFunctionNode(value: unknown): value is NodeRecord {
  return (
    isRecord(value) &&
    (value['type'] === 'FunctionDeclaration' ||
      value['type'] === 'FunctionExpression' ||
      value['type'] === 'ArrowFunctionExpression')
  );
}

function isParameterInitializerScope(scope: Scope, at: unknown): boolean {
  const block: unknown = scope.block;
  if (!isFunctionNode(block) || !Array.isArray(block['params'])) return false;
  return block['params'].some((parameter: unknown) => rangeContains(parameter, at));
}

function shouldSkipVariable(
  scope: Scope,
  variable: Variable,
  at: unknown,
  ignored: ReadonlySet<Variable>,
): boolean {
  if (ignored.has(variable)) return true;
  if (!variable.defs.some((entry) => !TYPE_DEFINITIONS.has(entry.type))) return true;
  return (
    scope.type === 'function' &&
    isParameterInitializerScope(scope, at) &&
    !variable.defs.some((entry) => entry.type === 'Parameter')
  );
}

function resolvedVariable(
  sourceCode: SourceCode,
  at: unknown,
  name: string,
  ignored: ReadonlySet<Variable> = new Set(),
): Variable | undefined {
  for (let scope = scopeAt(sourceCode, at); scope !== null; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable === undefined) continue;
    if (!shouldSkipVariable(scope, variable, at, ignored)) return variable;
  }
  return undefined;
}

function importStatus(
  sourceCode: SourceCode,
  at: unknown,
  name: string,
  ignored: ReadonlySet<Variable> = new Set(),
): ImportStatus {
  const variable = resolvedVariable(sourceCode, at, name, ignored);
  if (variable === undefined) return 'unbound';
  const info = importBindingInfo(variable);
  if (info === undefined) return 'other';
  return info.typeOnly ? 'type' : 'value';
}

export function isEmittedCallee(sourceCode: SourceCode, callee: unknown, base: string): boolean {
  const name = identifierName(callee);
  if (name === undefined) return false;
  const status = importStatus(sourceCode, callee, name);
  if (status === 'unbound') return isEmitted(name, base);
  if (status !== 'value') return false;
  const variable = visibleImport(sourceCode, callee, name);
  return (
    variable?.imported === base &&
    variable.source.startsWith(BETTER_EFFECT_SCOPE) &&
    !variable.typeOnly
  );
}

function visibleImport(
  sourceCode: SourceCode,
  at: unknown,
  name: string,
): ImportBindingInfo | undefined {
  const variable = resolvedVariable(sourceCode, at, name);
  return variable === undefined ? undefined : importBindingInfo(variable);
}

export function emittedNameAt(
  sourceCode: SourceCode,
  name: string,
  call: unknown,
  wrapper: unknown,
): string | undefined {
  const wrapperVariables = declaredVariablesAt(sourceCode, wrapper);
  const parameters = wrapperVariables.filter((variable) =>
    variable.defs.some((definition) => definition.type === 'Parameter'),
  );
  const ignored = new Set(
    wrapperVariables.filter(
      (variable) => !variable.defs.some((definition) => definition.type === 'Parameter'),
    ),
  );
  const typeOnly = typeOnlyLocals(sourceCode);
  const state = { hidden: false };
  const local = importedLocal(sourceCode, name, (candidate) => {
    if (typeOnly.has(candidate)) return false;
    const status = importStatus(sourceCode, call, candidate, ignored);
    if (status === 'value') {
      const info = visibleImport(sourceCode, call, candidate);
      if (
        info?.imported === name &&
        info.source.startsWith(BETTER_EFFECT_SCOPE) &&
        !parameters.some((variable) => variable.name === candidate)
      ) {
        return true;
      }
    }
    state.hidden = true;
    return false;
  });
  if (local !== undefined || state.hidden) return local;
  return freshLocal(sourceCode, name);
}
