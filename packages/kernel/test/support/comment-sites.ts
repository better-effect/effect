import ts from 'typescript';
import { parsedSource } from './erased-op-spellings.ts';

export interface CommentSite {
  readonly file: string;
  readonly line: number;
}

const DISABLE_PREFIXES: readonly string[] = ['eslint-disable', 'oxlint-disable'];
const ENABLE_PREFIXES: readonly string[] = ['eslint-enable', 'oxlint-enable'];
const REASON_MARK = / -- +\S/u;
const WORKAROUND_LINK = /^workaround: https:\/\/\S+/u;
const SEE_LINK = /^@see https:\/\/\S+/u;
const DOC_GUTTER = /^\*+ */u;
const QUIET_TAGS: readonly string[] = ['@internal', '@deprecated'];
const DOC_OPEN = '/**';
const BLOCK_OPEN = '/*';
const MARKER_LENGTH = 2;

const isDocNode = (node: ts.Node): boolean =>
  node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;

function commentRangesOf(source: ts.SourceFile): readonly ts.CommentRange[] {
  const ranges = new Map<number, ts.CommentRange>();
  const visit = (node: ts.Node): void => {
    const found = [
      ...(ts.getLeadingCommentRanges(source.text, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(source.text, node.end) ?? []),
    ];
    for (const range of found) {
      ranges.set(range.pos, range);
    }
    for (const child of node.getChildren(source).filter((item) => !isDocNode(item))) {
      visit(child);
    }
  };
  visit(source);
  return [...ranges.values()].toSorted((first, second) => first.pos - second.pos);
}

const bodyOf = (comment: string): string =>
  comment
    .slice(MARKER_LENGTH, comment.startsWith(BLOCK_OPEN) ? -MARKER_LENGTH : comment.length)
    .trim();

const startsWithAny = (text: string, prefixes: readonly string[]): boolean =>
  prefixes.some((prefix) => text.startsWith(prefix));

const isDirective = (body: string): boolean =>
  startsWithAny(body, ENABLE_PREFIXES) ||
  (startsWithAny(body, DISABLE_PREFIXES) && REASON_MARK.test(body));

function isLinkedDoc(comment: string): boolean {
  if (!comment.startsWith(DOC_OPEN)) {
    return false;
  }
  const lines = comment
    .slice(DOC_OPEN.length, -MARKER_LENGTH)
    .split('\n')
    .map((line) => line.trim().replace(DOC_GUTTER, ''))
    .filter((line) => line !== '');
  const links = lines.filter((line) => SEE_LINK.test(line));
  const text = lines.filter((line) => !SEE_LINK.test(line) && !startsWithAny(line, QUIET_TAGS));
  return links.length === 1 && text.length === 1 && !startsWithAny(text.join(''), ['@']);
}

const isAllowed = (comment: string): boolean =>
  isDirective(bodyOf(comment)) || WORKAROUND_LINK.test(bodyOf(comment)) || isLinkedDoc(comment);

export function commentSitesOf(file: string, text: string): readonly CommentSite[] {
  const source = parsedSource(file, text);
  return commentRangesOf(source)
    .filter((range) => !isAllowed(text.slice(range.pos, range.end)))
    .map((range) => ({ file, line: source.getLineAndCharacterOfPosition(range.pos).line + 1 }));
}
