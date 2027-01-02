import type { Fix, Fixer, SourceCode } from '@oxlint/plugins';
import { asNode, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { childOf } from '../../kit/node-guards.ts';

export function importRemoval(
  declaration: NodeRecord,
  specifier: NodeRecord,
  source: string,
): readonly [number, number] {
  const all = nodesOf(declaration['specifiers']);
  const [start, end] = rangeOf(specifier);
  if (all.length === 1) {
    const [dStart, dEnd] = rangeOf(declaration);
    let stop = dEnd;
    if (source.startsWith('\r\n', stop)) stop += 2;
    else if (source.startsWith('\n', stop)) stop += 1;
    return [dStart, stop];
  }
  const index = all.indexOf(specifier);
  const next = all[index + 1];
  if (next !== undefined) return [start, rangeOf(next)[0]];
  const previous = all[index - 1];
  return previous === undefined ? [start, end] : [rangeOf(previous)[1], end];
}

interface ListCut {
  readonly start: number;
  readonly end: number;
  readonly lead: '' | ' ';
}

function listCutOf(
  declaration: NodeRecord,
  specifier: NodeRecord,
  sourceCode: SourceCode,
): ListCut | undefined {
  const all = nodesOf(declaration['specifiers']);
  const defaultSpecifier = all[0];
  const namedSpecifier = all[1];
  if (
    defaultSpecifier?.['type'] !== 'ImportDefaultSpecifier' ||
    namedSpecifier?.['type'] !== 'ImportSpecifier'
  )
    return undefined;
  if (specifier === defaultSpecifier) {
    return defaultListCut(defaultSpecifier, namedSpecifier, sourceCode);
  }
  return specifier === namedSpecifier && all.length === 2
    ? namedListCut(declaration, defaultSpecifier, sourceCode)
    : undefined;
}

function defaultListCut(
  defaultSpecifier: NodeRecord,
  namedSpecifier: NodeRecord,
  sourceCode: SourceCode,
): ListCut | undefined {
  const brace = sourceCode.getTokenBefore(asNode(namedSpecifier));
  return brace?.value === '{'
    ? { start: rangeOf(defaultSpecifier)[0], end: brace.range[0], lead: '' }
    : undefined;
}

function namedListCut(
  declaration: NodeRecord,
  defaultSpecifier: NodeRecord,
  sourceCode: SourceCode,
): ListCut | undefined {
  const source = childOf(declaration, 'source');
  if (source === undefined) return undefined;
  const from = sourceCode.getTokenBefore(asNode(source));
  return from?.value === 'from'
    ? { start: rangeOf(defaultSpecifier)[1], end: from.range[0], lead: ' ' }
    : undefined;
}

function importGap(sourceCode: SourceCode, declaration: NodeRecord, cut: ListCut): string {
  let gap: string = cut.lead;
  const comments = sourceCode
    .getCommentsInside(asNode(declaration))
    .filter((comment) => cut.start <= comment.range[0] && comment.range[1] <= cut.end);
  const source = sourceCode.text.slice(cut.start, cut.end);
  const lineEnding = source.includes('\r\n') ? '\r\n' : '\n';
  for (const comment of comments) {
    gap += sourceCode.text.slice(comment.range[0], comment.range[1]);
    gap += comment.type === 'Line' ? lineEnding : ' ';
  }
  return gap;
}

export function importRemovalFix(
  declaration: NodeRecord,
  specifier: NodeRecord,
  sourceCode: SourceCode,
  fixer: Fixer,
): Fix | undefined {
  const cut = listCutOf(declaration, specifier, sourceCode);
  if (cut !== undefined) {
    return fixer.replaceTextRange([cut.start, cut.end], importGap(sourceCode, declaration, cut));
  }
  const range = importRemoval(declaration, specifier, sourceCode.text);
  return fixer.removeRange([range[0], range[1]]);
}
