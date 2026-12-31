import type { Fix, Scope, SourceCode, Variable } from '@oxlint/plugins';
import {
  createSourceFile,
  forEachChild,
  isBindingElement,
  isExpressionWithTypeArguments,
  isIdentifier,
  isInterfaceDeclaration,
  isParameter,
  isTypeAliasDeclaration,
  isTypeNode,
  isVariableDeclaration,
  ScriptKind,
  ScriptTarget,
} from 'typescript';
import type { Node as TsNode } from 'typescript';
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
const SCRIPT_KINDS: readonly ScriptKind[] = Object.freeze([ScriptKind.TS, ScriptKind.TSX]);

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

interface Span {
  readonly fix: Fix;
  readonly written: readonly [number, number];
}

interface Rewrite {
  readonly text: string;
  readonly spans: readonly Span[];
}

function rewriteOf(source: string, fixes: readonly Fix[]): Rewrite {
  const spans: Span[] = [];
  let text = '';
  let copied = 0;
  for (const fix of fixes.toSorted(
    ({ range: left }, { range: right }) => left[0] + left[1] - right[0] - right[1],
  )) {
    const [from, to] = fix.range;
    text += source.slice(copied, from);
    spans.push({ fix, written: [text.length, text.length + fix.text.length] });
    text += fix.text;
    copied = to;
  }
  return { text: `${text}${source.slice(copied)}`, spans };
}

const isTypeOnly = (node: TsNode): boolean =>
  isInterfaceDeclaration(node) ||
  isTypeAliasDeclaration(node) ||
  (isTypeNode(node) && !isExpressionWithTypeArguments(node));

const declaresValue = (node: TsNode, name: string): boolean =>
  (isParameter(node) || isVariableDeclaration(node) || isBindingElement(node)) &&
  isIdentifier(node.name) &&
  node.name.text === name;

function bindingStarts(text: string, kind: ScriptKind, name: string): readonly number[] {
  const file = createSourceFile('fix.ts', text, ScriptTarget.Latest, false, kind);
  const starts: number[] = [];
  const visit = (node: TsNode): void => {
    if (isTypeOnly(node)) return;
    if (declaresValue(node, name)) starts.push(node.getStart(file));
    forEachChild(node, visit);
  };
  forEachChild(file, visit);
  return starts;
}

function countWithin(starts: readonly number[], [from, to]: readonly [number, number]): number {
  return starts.filter((start) => start >= from && start < to).length;
}

function bindsItself(
  source: string,
  rewrite: Rewrite,
  name: string,
  { fix, written }: Span,
): boolean {
  return SCRIPT_KINDS.some(
    (kind) =>
      countWithin(bindingStarts(rewrite.text, kind, name), written) >
      countWithin(bindingStarts(source, kind, name), fix.range),
  );
}

export function writesShadowedName(sourceCode: SourceCode, fixes: readonly Fix[]): boolean {
  const rewrite = rewriteOf(sourceCode.text, fixes);
  return [...importedNames(sourceCode.ast)].some(
    ([name, { source }]) =>
      source.startsWith(BETTER_EFFECT_SCOPE) &&
      rewrite.spans.some(
        (span) =>
          mentionEnds(span.fix.text, name).length > 0 &&
          (isHiddenFrom(sourceCode, name, span.fix) ||
            bindsItself(sourceCode.text, rewrite, name, span)),
      ),
  );
}
