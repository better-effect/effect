import type { Fix, SourceCode } from '@oxlint/plugins';
import { importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const IDENTIFIER_AT_START = Object.freeze(/^(?:[\p{ID_Start}$_]|\\u)/u);
const TYPEOF_OPERAND_AT_START = Object.freeze(
  /^(?:async(?!\s*=>)|class|function)(?![\p{ID_Continue}$])/u,
);
const NAME_AT_END = Object.freeze(
  /(?:[\p{ID_Continue}$\u200C\u200D]|\\u\{[0-9a-fA-F]+\}|(?<!\.\.)\.[^\S\n\r\u2028\u2029]*)$/u,
);
const TYPEOF_AT_END = Object.freeze(/(?<![\p{ID_Continue}$.])typeof[^\S\n\r\u2028\u2029]+$/u);

function copiesOf(text: string, part: string): number {
  const startsAsWord = IDENTIFIER_AT_START.test(part);
  const canFollowTypeof = TYPEOF_OPERAND_AT_START.test(part);
  let copies = 0;
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) {
    const before = text.slice(0, at);
    const isInsideName = startsAsWord && NAME_AT_END.test(before);
    const isInType = startsAsWord && !canFollowTypeof && TYPEOF_AT_END.test(before);
    if (!isInsideName && !isInType) copies += 1;
  }
  return copies;
}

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

function parameterNames(parameters: string): readonly string[] {
  const members = /^\s*\{([^{}]*)\}/u.exec(parameters)?.[1];
  const names =
    members === undefined
      ? parameters.replace(/[:=?][\s\S]*$/u, '').split(',')
      : members
          .split(',')
          .map((member) => member.replace(/=[\s\S]*$/u, '').replace(/^[^:]*:/u, ''));
  return names.map((name) => name.trim());
}

function bindingsOf(text: string, name: string): number {
  const parameters = [...text.matchAll(/\(([^()]*)\)\s*=>/gu)].flatMap(([, list = '']) =>
    parameterNames(list),
  );
  const declared = [
    ...text.matchAll(/(?<![\p{ID_Continue}$.])(?:const|using)\s+([\p{ID_Continue}$]+)/gu),
  ].map(([, constant]) => constant);
  return [...parameters, ...declared].filter((bound) => bound === name).length;
}

function bindsItself(
  sourceCode: SourceCode,
  name: string,
  { range: [from, to], text }: Fix,
): boolean {
  return bindingsOf(text, name) > bindingsOf(sourceCode.text.slice(from, to), name);
}

export function writesShadowedName(sourceCode: SourceCode, fixes: readonly Fix[]): boolean {
  return [...importedNames(sourceCode.ast)].some(
    ([name, { source }]) =>
      source.startsWith(BETTER_EFFECT_SCOPE) &&
      fixes.some(
        (fix) =>
          mentions(fix.text, name) &&
          (isHiddenFrom(sourceCode, name, fix) || bindsItself(sourceCode, name, fix)),
      ),
  );
}
