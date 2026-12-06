import ts from 'typescript';

export type DirectiveKind = 'disable' | 'disable-line' | 'disable-next-line' | 'enable';

export interface DisableDirective {
  readonly kind: DirectiveKind;
  readonly rules: readonly string[];
  readonly line: number;
  readonly endLine: number;
}

export interface LintReport {
  readonly ruleId: string | null;
  readonly line: number;
}

export interface UnusedFinding {
  readonly line: number;
  readonly rule: string;
}

export const DIRECTIVE_PREFIX = 'rslint-';
export const REASON_SEPARATOR = ' -- ';
export const ALL_RULES = 'all rules';

const DIRECTIVE_KINDS: readonly DirectiveKind[] = [
  'disable',
  'disable-line',
  'disable-next-line',
  'enable',
];
const PARSED_NAME = 'directives.ts';
const COMMENT_MARK_LENGTH = 2;
const WHITESPACE = /\s+/g;
const RULE_SEPARATOR = /[\s,]+/;
const NOT_A_LINE_BREAK = /[^\r\n]/g;

interface Located {
  readonly directive: DisableDirective;
  readonly start: number;
  readonly end: number;
}

function commentsAround(text: string, node: ts.Node): readonly ts.CommentRange[] {
  const leading = ts.getLeadingCommentRanges(text, node.pos) ?? [];
  const trailing = ts.getTrailingCommentRanges(text, node.end) ?? [];
  return [...leading, ...trailing];
}

function commentsOf(source: ts.SourceFile): readonly ts.CommentRange[] {
  const found = new Map<number, ts.CommentRange>();
  const visit = (node: ts.Node): void => {
    if (ts.isJSDoc(node)) return;
    const children = node.getChildren(source);
    if (children.length > 0) {
      children.forEach(visit);
      return;
    }
    for (const range of commentsAround(source.text, node)) found.set(range.pos, range);
  };
  visit(source);
  return [...found.values()].toSorted((left, right) => left.pos - right.pos);
}

function bodyOf(text: string, range: ts.CommentRange): string {
  const block = range.kind === ts.SyntaxKind.MultiLineCommentTrivia;
  const end = block ? range.end - COMMENT_MARK_LENGTH : range.end;
  return text
    .slice(range.pos + COMMENT_MARK_LENGTH, end)
    .replace(WHITESPACE, ' ')
    .trim();
}

function directiveOf(source: ts.SourceFile, range: ts.CommentRange): DisableDirective | undefined {
  const body = bodyOf(source.text, range);
  const [word = ''] = body.split(' ');
  const kind = DIRECTIVE_KINDS.find((name) => `${DIRECTIVE_PREFIX}${name}` === word);
  if (kind === undefined) return undefined;
  const [named = ''] = `${body.slice(word.length)} `.split(REASON_SEPARATOR);
  const lineAt = (position: number): number =>
    source.getLineAndCharacterOfPosition(position).line + 1;
  return {
    kind,
    rules: named.split(RULE_SEPARATOR).filter((rule) => rule !== ''),
    line: lineAt(range.pos),
    endLine: lineAt(range.end - 1),
  };
}

function locate(text: string): readonly Located[] {
  const source = ts.createSourceFile(PARSED_NAME, text, ts.ScriptTarget.Latest, true);
  return commentsOf(source).flatMap((range) => {
    const directive = directiveOf(source, range);
    return directive === undefined ? [] : [{ directive, start: range.pos, end: range.end }];
  });
}

export function parseDisableDirectives(text: string): readonly DisableDirective[] {
  return locate(text).map(({ directive }) => directive);
}

function closes(enable: DisableDirective, rule: string | undefined): boolean {
  if (enable.kind !== 'enable') return false;
  return enable.rules.length === 0 || (rule !== undefined && enable.rules.includes(rule));
}

function coveredLines(
  directive: DisableDirective,
  rule: string | undefined,
  later: readonly DisableDirective[],
): readonly [number, number] {
  if (directive.kind === 'disable-line') return [directive.line, directive.endLine];
  if (directive.kind === 'disable-next-line') return [directive.endLine + 1, directive.endLine + 1];
  const enable = later.find((candidate) => closes(candidate, rule));
  return [directive.line, enable?.line ?? Number.POSITIVE_INFINITY];
}

function isUsed(
  directive: DisableDirective,
  rule: string | undefined,
  later: readonly DisableDirective[],
  reports: readonly LintReport[],
): boolean {
  return reports.some(({ ruleId, line }) => {
    if (rule === undefined ? ruleId === null : ruleId !== rule) return false;
    const [first, last] = coveredLines(directive, rule ?? ruleId ?? undefined, later);
    return line >= first && line <= last;
  });
}

function idleRules(
  directive: DisableDirective,
  later: readonly DisableDirective[],
  reports: readonly LintReport[],
): readonly string[] {
  const idle = (rule: string | undefined): boolean => !isUsed(directive, rule, later, reports);
  if (directive.rules.length === 0) return idle(undefined) ? [ALL_RULES] : [];
  return directive.rules.filter(idle);
}

export function findUnusedDirectives(
  text: string,
  reports: readonly LintReport[],
): readonly UnusedFinding[] {
  const directives = parseDisableDirectives(text);
  return directives.flatMap((directive, index) => {
    if (directive.kind === 'enable') return [];
    const rules = idleRules(directive, directives.slice(index + 1), reports);
    return rules.map((rule) => ({ line: directive.line, rule }));
  });
}

export function blankDirectives(text: string): string {
  return locate(text).reduce(
    (blanked, { start, end }) =>
      blanked.slice(0, start) +
      blanked.slice(start, end).replace(NOT_A_LINE_BREAK, ' ') +
      blanked.slice(end),
    text,
  );
}
