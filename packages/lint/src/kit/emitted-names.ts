import type { SourceCode } from '@oxlint/plugins';
import { identifierName } from './ast.ts';
import { importedNames } from './imports.ts';
import { scopeAt, visibleVariable } from './node-guards.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const ALIAS_SUFFIX = 'Op';

export function declaredNames(sourceCode: SourceCode): ReadonlySet<string> {
  const names = new Set<string>();
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) {
      if (variable.defs.length > 0) names.add(variable.name);
    }
  }
  return names;
}

function importedLocal(sourceCode: SourceCode, name: string): string | undefined {
  for (const [local, entry] of importedNames(sourceCode.ast)) {
    if (entry.imported === name && entry.source.startsWith(BETTER_EFFECT_SCOPE)) return local;
  }
  return undefined;
}

export function emittedName(sourceCode: SourceCode, name: string): string {
  const local = importedLocal(sourceCode, name);
  if (local !== undefined) return local;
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

export function isEmittedCallee(sourceCode: SourceCode, callee: unknown, base: string): boolean {
  const name = identifierName(callee);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(sourceCode, callee), name);
  if (variable === undefined) return isEmitted(name, base);
  if (variable.defs[0]?.type !== 'ImportBinding') return false;
  const entry = importedNames(sourceCode.ast).get(name);
  return entry?.imported === base && entry.source.startsWith(BETTER_EFFECT_SCOPE);
}
