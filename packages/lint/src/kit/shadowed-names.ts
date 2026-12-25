import type { Fix, SourceCode } from '@oxlint/plugins';
import { importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';

const copiesOf = (text: string, part: string): number => text.split(part).length - 1;

function mentions(text: string, name: string): boolean {
  const words = text.matchAll(
    /(?<![\p{ID_Continue}$'"]|(?<!\.\.)\.)[\p{ID_Start}$_][\p{ID_Continue}$]*(?![\p{ID_Continue}$'"]|\s*:)/gu,
  );
  return [...words].some(([word]) => word === name);
}

function isHiddenFrom(
  sourceCode: SourceCode,
  name: string,
  { range: [from, to], text }: Fix,
): boolean {
  const replaced = sourceCode.text.slice(from, to);
  return sourceCode.scopeManager.scopes.some((scope) => {
    const hides = scope.set.get(name)?.defs.some((found) => found.type !== 'ImportBinding');
    if (hides !== true) return false;
    const [start, end] = scope.block.range;
    if (start < from || to < end) return start < to && from < end;
    const declaring = sourceCode.text.slice(start, end);
    return copiesOf(text, declaring) !== copiesOf(replaced, declaring);
  });
}

export function writesShadowedName(sourceCode: SourceCode, fixes: readonly Fix[]): boolean {
  return [...importedNames(sourceCode.ast)].some(
    ([name, { source }]) =>
      source.startsWith(BETTER_EFFECT_SCOPE) &&
      fixes.some((fix) => mentions(fix.text, name) && isHiddenFrom(sourceCode, name, fix)),
  );
}
