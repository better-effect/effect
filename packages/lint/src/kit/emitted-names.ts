import type { SourceCode } from '@oxlint/plugins';
import { importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const ALIAS_SUFFIX = 'Op';

const declaredCache = new WeakMap<SourceCode, ReadonlySet<string>>();

/** Every name declared anywhere in the file (any scope, imports included). */
export function declaredNames(sourceCode: SourceCode): ReadonlySet<string> {
  const cached = declaredCache.get(sourceCode);
  if (cached !== undefined) return cached;
  const names = new Set<string>();
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) {
      if (variable.defs.length > 0) names.add(variable.name);
    }
  }
  declaredCache.set(sourceCode, names);
  return names;
}

/** Local name of the file's own import of the better-effect export `name`, if it has one. */
function importedLocal(sourceCode: SourceCode, name: string): string | undefined {
  for (const [local, entry] of importedNames(sourceCode.ast)) {
    if (entry.imported === name && entry.source.startsWith(BETTER_EFFECT_SCOPE)) return local;
  }
  return undefined;
}

/**
 * Name under which a fixer writes the better-effect value `name` (`run`, `unwrap`, `map`, ...) in this file: the
 * local name of the file's import of it, else `name` itself, else - when the file declares `name` itself - the
 * alias `<name>Op` (`<name>Op2`, ... when that is taken too). `migrate-imports` imports the alias as
 * `<name> as <alias>`, so every rule that emits the name must ask here and agree on the spelling.
 */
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

/** The better-effect export an alias written by `emittedName` stands for (`runOp2` gives `run`), or undefined. */
export function aliasBase(alias: string): string | undefined {
  const match = /^([A-Za-z_$][\w$]*?)Op\d*$/.exec(alias);
  return match?.[1];
}

/** True when `name` is the better-effect export `base` as a fixer writes it: the name itself or its alias (`op`, `opOp`, `opOp2`). */
export function isEmitted(name: unknown, base: string): boolean {
  return name === base || (typeof name === 'string' && aliasBase(name) === base);
}
