import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord } from './ast.ts';
import { declaredVariablesAt, scopeAt } from './node-guards.ts';
import { importedNames, variableNamed } from './imports.ts';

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

function importStatus(sourceCode: SourceCode, at: unknown, name: string): ImportStatus {
  const variable = variableNamed(scopeAt(sourceCode, at), name, (candidate) =>
    candidate.defs.some((entry) => !TYPE_DEFINITIONS.has(entry.type)),
  );
  if (variable === undefined) return 'unbound';
  const definition = variable.defs.find((entry) => !TYPE_DEFINITIONS.has(entry.type));
  if (definition?.type !== 'ImportBinding') return 'other';
  const specifier: unknown = definition.node;
  const declaration: unknown = definition.parent;
  if (!isRecord(specifier) || !isRecord(declaration)) return 'other';
  return specifier['importKind'] === 'type' || declaration['importKind'] === 'type'
    ? 'type'
    : 'value';
}

export function isEmittedCallee(sourceCode: SourceCode, callee: unknown, base: string): boolean {
  const name = identifierName(callee);
  if (name === undefined) return false;
  const status = importStatus(sourceCode, callee, name);
  if (status === 'unbound') return isEmitted(name, base);
  if (status !== 'value') return false;
  const entry = importedNames(sourceCode.ast).get(name);
  return entry?.imported === base && entry.source.startsWith(BETTER_EFFECT_SCOPE);
}

export function emittedNameAt(
  sourceCode: SourceCode,
  name: string,
  call: unknown,
  wrapper: unknown,
): string | undefined {
  const parameters = declaredVariablesAt(sourceCode, wrapper);
  const state = { hidden: false };
  const local = importedLocal(sourceCode, name, (candidate) => {
    const status = importStatus(sourceCode, call, candidate);
    if (status === 'type') return false;
    if (status === 'value' && !parameters.some((variable) => variable.name === candidate)) {
      return true;
    }
    state.hidden = true;
    return false;
  });
  if (local !== undefined || state.hidden) return local;
  return freshLocal(sourceCode, name);
}
