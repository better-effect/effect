import type { Fix, SourceCode } from '@oxlint/plugins';
import { importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const WORD = Object.freeze(/(?<![\w$.'"])[A-Za-z_$][\w$]*(?![\w$'"]|\s*:)/gu);

const countOf = (text: string, name: string): number =>
  [...text.matchAll(WORD)].filter(([word]) => word === name).length;

function isHiddenFrom(
  sourceCode: SourceCode,
  name: string,
  { range: [from, to], text }: Fix,
): boolean {
  return sourceCode.scopeManager.scopes.some((scope) => {
    const hides = scope.set.get(name)?.defs.some((found) => found.type !== 'ImportBinding');
    if (hides !== true) return false;
    const [start, end] = scope.block.range;
    const rewritten = from <= start && end <= to;
    const overlaps = !rewritten && start < to && from < end;
    return overlaps || (rewritten && !text.includes(sourceCode.text.slice(start, end)));
  });
}

export function writesShadowedName(sourceCode: SourceCode, fixes: readonly Fix[]): boolean {
  const written = fixes.map(({ text }) => text).join('\n');
  const replaced = fixes.map(({ range }) => sourceCode.text.slice(range[0], range[1])).join('\n');
  return [...importedNames(sourceCode.ast)].some(
    ([name, { source }]) =>
      source.startsWith(BETTER_EFFECT_SCOPE) &&
      countOf(written, name) > countOf(replaced, name) &&
      fixes.some((fix) => countOf(fix.text, name) > 0 && isHiddenFrom(sourceCode, name, fix)),
  );
}
