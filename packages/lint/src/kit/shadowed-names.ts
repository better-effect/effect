import type { Fix, SourceCode } from '@oxlint/plugins';
import { commentFreeText } from './comment-free-text.ts';
import { importedNames } from './imports.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const QUOTED = /'[^'\\\n\r]*(?:\\[\s\S][^'\\\n\r]*)*'|"[^"\\\n\r]*(?:\\[\s\S][^"\\\n\r]*)*"/u
  .source;
const QUOTE = Object.freeze(/^['"`]/u);
const DEPTH_STEPS: ReadonlyMap<string, number> = new Map([
  ['[', 1],
  ['{', 1],
  [']', -1],
  ['}', -1],
]);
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

const unquoted = (piece: string): string => (QUOTE.test(piece) ? '""' : piece);

function membersOf(pattern: string): readonly string[] {
  const pieces =
    /'[^'\\]*(?:\\[\s\S][^'\\]*)*'|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|`[^`\\]*(?:\\[\s\S][^`\\]*)*`|[[\]{},]|[^'"`[\]{},]+/gu;
  const members = [''];
  let depth = 0;
  for (const [piece] of pattern.matchAll(pieces)) {
    const step = DEPTH_STEPS.get(piece) ?? 0;
    depth += Math.min(step, 0);
    if (depth === 0 && piece === '}') break;
    if (depth === 1 && piece === ',') members.push('');
    else if (depth > 0) members.push(`${members.pop() ?? ''}${unquoted(piece)}`);
    depth += Math.max(step, 0);
  }
  return members;
}

function parameterNames(parameters: string): readonly string[] {
  const names = /^\s*\{/u.test(parameters)
    ? membersOf(parameters).map((member) =>
        member.replace(/=[\s\S]*$/u, '').replace(/^[^:]*:/u, ''),
      )
    : parameters.replace(/[:=?][\s\S]*$/u, '').split(',');
  return names.map((name) => name.trim());
}

function withoutCopiedComments(sourceCode: SourceCode, text: string): string {
  const comments = sourceCode
    .getAllComments()
    .map(({ range }) => sourceCode.text.slice(...range))
    .toSorted((left, right) => right.length - left.length);
  if (comments.length === 0) return text;
  const spellings = comments.map((comment) =>
    comment.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`),
  );
  const token = new RegExp([QUOTED, ...spellings].join('|'), 'gu');
  return text.replace(token, (found) => (QUOTE.test(found) ? found : ' '));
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

function bindsItself(sourceCode: SourceCode, name: string, { range, text }: Fix): boolean {
  const written = withoutCopiedComments(sourceCode, text);
  return bindingsOf(written, name) > bindingsOf(commentFreeText(sourceCode, range), name);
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
