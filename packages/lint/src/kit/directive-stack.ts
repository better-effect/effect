import type { SourceCode } from '@oxlint/plugins';

const NEXT_LINE_DIRECTIVE = Object.freeze(
  /^[\s*/]*(?:(?:eslint|oxlint|rslint)-disable-next-line|@ts-expect-error|@ts-ignore)/u,
);

type Span = readonly [start: number, end: number];

interface Remark {
  readonly span: Span;
  readonly value: string;
}

const lineAt = (source: SourceCode, offset: number): number => source.getLocFromIndex(offset).line;

export function nextLineDirectives(
  source: SourceCode,
  remarks: readonly Remark[],
): ReadonlyMap<number, Span> {
  const byLastLine = new Map<number, Span>();
  for (const { span, value } of remarks) {
    if (!NEXT_LINE_DIRECTIVE.test(value)) continue;
    const line = lineAt(source, span[1]);
    if (!byLastLine.has(line)) byLastLine.set(line, span);
  }
  return byLastLine;
}

export function aboveDirectives(
  source: SourceCode,
  directives: ReadonlyMap<number, Span>,
  anchor: number,
): number | undefined {
  let point = anchor;
  let directive = directives.get(lineAt(source, point) - 1);
  while (directive !== undefined) {
    const [start, end] = directive;
    if (source.text.slice(end, point).trim() !== '') return undefined;
    point = start;
    directive = directives.get(lineAt(source, point) - 1);
  }
  return point;
}
