import type { Fix, Scope, SourceCode, Variable } from '@oxlint/plugins';
import { asRecord } from './ast.ts';
import { hidesValueAt } from './emitted-names.ts';
import { importedNames } from './imports.ts';
import { paramsText } from './text.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';
const IDENTIFIER_AT_START = Object.freeze(/^(?:[\p{ID_Start}$_]|\\u)/u);
const TYPEOF_OPERAND_AT_START = Object.freeze(
  /^(?:async(?!\s*=>)|class|function)(?![\p{ID_Continue}$])/u,
);
const NAME_AT_END = Object.freeze(
  /(?:[\p{ID_Continue}$\u200C\u200D]|\\u\{[0-9a-fA-F]+\}|(?<!\.\.)\.[^\S\n\r\u2028\u2029]*)$/u,
);
const TYPEOF_AT_END = Object.freeze(/(?<![\p{ID_Continue}$.])typeof[^\S\n\r\u2028\u2029]+$/u);
const TYPE_TOKEN = Object.freeze(
  /=>|[<>]|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/.*/u,
);
const NO_VALUE_DEFINITIONS: ReadonlySet<string> = new Set(['ImportBinding', 'Type']);
const NESTING: ReadonlyMap<string, number> = new Map([
  ['{', 1],
  ['[', 1],
  ['}', -1],
  [']', -1],
]);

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

function typeArgumentsEnd(text: string): number {
  let depth = 0;
  for (const { 0: token, index } of text.matchAll(new RegExp(TYPE_TOKEN, 'gu'))) {
    if (token === '<') depth += 1;
    if (token === '>') depth -= 1;
    if (depth === 0) return index + 1;
  }
  return text.length;
}

function isCalledIn(following: string): boolean {
  const rest = following.trimStart();
  const called = rest.startsWith('<') ? rest.slice(typeArgumentsEnd(rest)) : rest;
  return called.trimStart().startsWith('(');
}

function mentionEnds(text: string, name: string): readonly number[] {
  const words = text.matchAll(
    /(?<![\p{ID_Continue}$'"]|(?<!\.\.)\.)[\p{ID_Start}$_][\p{ID_Continue}$]*(?![\p{ID_Continue}$'"]|\s*:)/gu,
  );
  return [...words].flatMap(({ 0: word, index }) => (word === name ? [index + name.length] : []));
}

function uncalledMentions(text: string, name: string): number {
  return mentionEnds(text, name).filter((end) => !isCalledIn(text.slice(end))).length;
}

interface Binding {
  readonly scope: Scope;
  readonly variable: Variable;
}

const holdsOtherValue = ({ defs }: Variable): boolean =>
  defs.some(({ type }) => !NO_VALUE_DEFINITIONS.has(type));

function hidesAround({ scope, variable }: Binding, fix: Fix): boolean {
  return holdsOtherValue(variable)
    ? hidesValueAt(scope, variable, fix)
    : uncalledMentions(fix.text, variable.name) > 0;
}

function keepsOwnName(source: string, { scope, variable }: Binding, text: string): boolean {
  const [start, blockEnd] = scope.block.range;
  const end = variable.defs[0]?.name.range[1] ?? blockEnd;
  return variable.references.length > 0 || copiesOf(text, source.slice(start, end)) > 0;
}

function parametersOf(source: string, { scope, variable }: Binding): string {
  const onlyParameter = variable.defs.every(({ type }) => type === 'Parameter');
  return onlyParameter ? paramsText(source, asRecord(scope.block)) : '';
}

function hidesInside(source: string, binding: Binding, { range, text }: Fix): boolean {
  const { scope, variable } = binding;
  const { name } = variable;
  const replaced = source.slice(...range);
  const declaring = source.slice(...scope.block.range);
  if (copiesOf(text, declaring) === copiesOf(replaced, declaring)) return false;
  if (!holdsOtherValue(variable)) {
    return uncalledMentions(text, name) > uncalledMentions(replaced, name);
  }
  if (scope.type === 'function-expression-name') return keepsOwnName(source, binding, text);
  const written = text.replace(parametersOf(source, binding), () => ' ');
  return mentionEnds(written, name).length > 0;
}

function isHiddenFrom(sourceCode: SourceCode, name: string, fix: Fix): boolean {
  const [from, to] = fix.range;
  return sourceCode.scopeManager.scopes.some((scope) => {
    const variable = scope.set.get(name);
    if (variable?.defs.some(({ type }) => type !== 'ImportBinding') !== true) return false;
    const [start, end] = scope.block.range;
    if (start >= from && end <= to) {
      return hidesInside(sourceCode.text, { scope, variable }, fix);
    }
    return start < to && from < end && hidesAround({ scope, variable }, fix);
  });
}

function destructuredMembers(list: string): readonly string[] {
  const members: string[] = [];
  let member = '';
  let depth = 0;
  for (const [token] of list.matchAll(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[\s\S]/gu,
  )) {
    const step = NESTING.get(token) ?? 0;
    depth += Math.min(step, 0);
    if (step < 0 && depth === 0) break;
    if (depth === 1 && token === ',') {
      members.push(member);
      member = '';
    } else if (depth > 0) {
      member += token;
    }
    depth += Math.max(step, 0);
  }
  return [...members, member];
}

function parameterNames(parameters: string): readonly string[] {
  const names = parameters.trimStart().startsWith('{')
    ? destructuredMembers(parameters).map((member) =>
        member.replace(/=[\s\S]*$/u, '').replace(/^[^:]*:/u, ''),
      )
    : parameters.replace(/[:=?][\s\S]*$/u, '').split(',');
  return names.map((name) => name.trim());
}

function bindingsOf(text: string, name: string): number {
  const parameters = [...text.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/gu)].flatMap(([, list = '']) =>
    parameterNames(list),
  );
  const declared = [
    ...text.matchAll(/(?<![\p{ID_Continue}$.])(?:const|using)\s+([\p{ID_Continue}$]+)/gu),
  ].map(([, constant]) => constant);
  return [...parameters, ...declared].filter((bound) => bound === name).length;
}

function bindsItself(sourceCode: SourceCode, name: string, { range, text }: Fix): boolean {
  const [from, to] = range;
  let replaced = sourceCode.text.slice(from, to);
  let written = text;
  const longestFirst = sourceCode
    .getAllComments()
    .toSorted((left, right) => right.value.length - left.value.length);
  for (const comment of longestFirst) {
    const [open, close] = comment.range;
    if (open < from || close > to) continue;
    const spelling = sourceCode.text.slice(open, close);
    replaced = replaced.replaceAll(spelling, () => ' ');
    written = written.replaceAll(spelling, () => ' ');
  }
  return bindingsOf(written, name) > bindingsOf(replaced, name);
}

export function writesShadowedName(sourceCode: SourceCode, fixes: readonly Fix[]): boolean {
  return [...importedNames(sourceCode.ast)].some(
    ([name, { source }]) =>
      source.startsWith(BETTER_EFFECT_SCOPE) &&
      fixes.some(
        (fix) =>
          mentionEnds(fix.text, name).length > 0 &&
          (isHiddenFrom(sourceCode, name, fix) || bindsItself(sourceCode, name, fix)),
      ),
  );
}
