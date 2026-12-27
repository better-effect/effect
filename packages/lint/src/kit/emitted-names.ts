import type { SourceCode } from '@oxlint/plugins';
import { importedNames } from './imports.ts';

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
  return importedLocal(sourceCode, name) ?? freeName(sourceCode, name);
}

export function freeName(sourceCode: SourceCode, name: string): string {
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
