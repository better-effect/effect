import type { Fix } from '@oxlint/plugins';
import { commentsIn } from './replacement-comments.ts';

export type Span = readonly [start: number, end: number];

export interface Remark {
  readonly span: Span;
  readonly value: string;
  readonly line: boolean;
}

export interface ReadFile {
  readonly text: string;
  readonly remarks: readonly Remark[];
}

interface Rewrite {
  readonly file: ReadFile;
  readonly fixes: readonly Fix[];
  readonly lines: readonly Span[];
  readonly code: string;
  readonly output: string;
  readonly outputLines: readonly Span[];
  readonly outputCode: string;
}

interface Pieces {
  readonly before: readonly Span[];
  readonly after: readonly Span[];
}

type Tally = ReadonlyMap<string, number>;

interface Count {
  readonly on: Tally;
  readonly off: Tally;
}

interface Crossing {
  readonly out: readonly string[];
  readonly in: readonly string[];
}

const SENSITIVE_DIRECTIVE = Object.freeze(
  /^[\s*/]*(?:(?:eslint|oxlint|rslint)-(?:disable|enable)|@ts-expect-error|@ts-ignore)/u,
);
const SAME_LINE_DIRECTIVE = Object.freeze(/^[\s*/]*(?:eslint|oxlint|rslint)-disable-line/u);
const NEXT_LINE_DIRECTIVE = Object.freeze(
  /^[\s*/]*(?:(?:eslint|oxlint|rslint)-disable-next-line|@ts-expect-error|@ts-ignore)/u,
);
const ENABLE_DIRECTIVE = Object.freeze(/^[\s*/]*(?:eslint|oxlint|rslint)-enable/u);
const TYPESCRIPT_DIRECTIVE = Object.freeze(/^[\s*/]*@ts-/u);
const SKIPPED_BY_TYPESCRIPT = Object.freeze(/^\s*(?:\/\/.*)?$/u);
const SKIPPED_WHEN_INSERTED = Object.freeze(/^[ \t]*(?:\/\/.*)?$/u);
export const LINE_BREAK = Object.freeze(/\r\n|[\n\r\u2028\u2029]/u);
const WORD_OR_NUMBER = Object.freeze(
  /\d[\p{ID_Continue}$]*(?:\.\d[\p{ID_Continue}$]*)?|[\p{ID_Start}$_][\p{ID_Continue}$]*/u,
);
const NUMBER_START = Object.freeze(/^\d/u);

export const isDirective = ({ value }: Remark): boolean => SENSITIVE_DIRECTIVE.test(value);

export const governsOwnLine = ({ value }: Remark): boolean => SAME_LINE_DIRECTIVE.test(value);

export const governsNextLine = ({ value }: Remark): boolean => NEXT_LINE_DIRECTIVE.test(value);

const governsOneLine = (remark: Remark): boolean =>
  governsOwnLine(remark) || governsNextLine(remark);

export const covers = ([start, end]: Span, [from, to]: Span): boolean => start <= from && to <= end;

export const byRange = ({ range: [from, to] }: Fix, { range: [start, end] }: Fix): number =>
  from === start ? to - end : from - start;

export function applied(text: string, fixes: readonly Fix[]): string {
  const sorted = fixes.toSorted(byRange);
  const written = sorted.map(
    ({ range, text: put }, index) =>
      `${text.slice(sorted[index - 1]?.range[1] ?? 0, range[0])}${put}`,
  );
  return `${written.join('')}${text.slice(sorted.at(-1)?.range[1] ?? 0)}`;
}

const blank = (text: string): string =>
  text.replaceAll(/[^\n\r\u2028\u2029]/gu, (found) => ' '.repeat(found.length));

const blanked = (text: string, spans: readonly Span[]): string =>
  applied(
    text,
    spans.map(([start, end]): Fix => ({
      range: [start, end],
      text: blank(text.slice(start, end)),
    })),
  );

function uncommented(text: string): string {
  let from = 0;
  const spans = commentsIn(text).comments.map((comment): Span => {
    const start = text.indexOf(comment, from);
    from = start + comment.length;
    return [start, from];
  });
  return blanked(text, spans);
}

function linesOf(text: string): readonly Span[] {
  const breaks = [...text.matchAll(new RegExp(LINE_BREAK, 'gu'))];
  const starts = [0, ...breaks.map((found) => found.index + found[0].length)];
  return starts.map((start, index): Span => [start, breaks[index]?.index ?? text.length]);
}

function rewriteOf(file: ReadFile, unsorted: readonly Fix[]): Rewrite {
  const fixes = unsorted.toSorted(byRange);
  const comments = file.remarks.map(({ span }) => span);
  const written = fixes.map((fix): Fix => ({ range: fix.range, text: uncommented(fix.text) }));
  const output = applied(file.text, fixes);
  return {
    file,
    fixes,
    lines: linesOf(file.text),
    code: blanked(file.text, comments),
    output,
    outputLines: linesOf(output),
    outputCode: applied(blanked(file.text, comments), written),
  };
}

const lineAt = (lines: readonly Span[], offset: number): number =>
  lines.findLastIndex(([start]) => start <= offset);

function governedLine(text: string, lines: readonly Span[], remark: Remark): Span | undefined {
  const [start, end] = remark.span;
  if (governsOwnLine(remark)) return lines[lineAt(lines, start)];
  const below = lines.slice(lineAt(lines, end) + 1);
  if (!TYPESCRIPT_DIRECTIVE.test(remark.value)) return below[0];
  return below.find((span) => !SKIPPED_BY_TYPESCRIPT.test(text.slice(...span)));
}

const textAt = (text: string, span: Span | undefined): string =>
  span === undefined ? '' : text.slice(...span).trim();

const movedRemark = (remark: Remark, at: number): Remark => ({
  ...remark,
  span: [at, at + remark.span[1] - remark.span[0]],
});

const shiftOf = (fixes: readonly Fix[]): number =>
  fixes.reduce((sum, { range: [start, end], text }) => sum + text.length - (end - start), 0);

const startInOutput = ({ fixes }: Rewrite, fix: Fix): number =>
  fix.range[0] + shiftOf(fixes.slice(0, fixes.indexOf(fix)));

const offsetInOutput = ({ fixes }: Rewrite, offset: number): number =>
  offset + shiftOf(fixes.filter(({ range }) => range[1] <= offset));

const isSkippedInsertion = ({ remarks }: ReadFile, { range: [from, to], text }: Fix): boolean =>
  from === to &&
  !remarks.some(({ span: [start, end] }) => start < from && from < end) &&
  text
    .split(LINE_BREAK)
    .every((line) => SKIPPED_WHEN_INSERTED.test(line) && !TYPESCRIPT_DIRECTIVE.test(line));

function cutsDirective({ file, fixes, lines }: Rewrite, remark: Remark): boolean {
  const [start, end] = remark.span;
  const isInside = (offset: number): boolean => start < offset && offset < end;
  const governed = governsNextLine(remark) ? governedLine(file.text, lines, remark) : undefined;
  const isHarmless = (fix: Fix): boolean =>
    TYPESCRIPT_DIRECTIVE.test(remark.value) && isSkippedInsertion(file, fix);
  return fixes.some((fix) => {
    const [from, to] = fix.range;
    const isBetween = governed !== undefined && end <= from && from < governed[0];
    return isInside(from) || isInside(to) || (isBetween && !isHarmless(fix));
  });
}

const occurrences = (text: string, part: string): number => text.split(part).length - 1;

function heldAt(rewrite: Rewrite, owner: Fix, { span }: Remark): number | undefined {
  const { text } = rewrite.file;
  const spelled = text.slice(...span);
  const expected = occurrences(text.slice(...owner.range), spelled);
  const { comments, complete } = commentsIn(owner.text);
  const read = comments.filter((comment) => comment === spelled).length;
  if (!complete || read !== expected || occurrences(owner.text, spelled) !== expected) {
    return undefined;
  }
  const ordinal = occurrences(text.slice(owner.range[0], span[0]), spelled);
  const ahead = owner.text
    .split(spelled)
    .slice(0, ordinal + 1)
    .join(spelled);
  return startInOutput(rewrite, owner) + ahead.length;
}

function changesHeldLine(rewrite: Rewrite, owner: Fix, remark: Remark): boolean {
  const at = heldAt(rewrite, owner, remark);
  if (at === undefined) return true;
  const { file, lines, output, outputLines } = rewrite;
  const before = governedLine(file.text, lines, remark);
  const after = governedLine(output, outputLines, movedRemark(remark, at));
  return textAt(file.text, before) !== textAt(output, after);
}

function tallyOf(code: string, spans: readonly Span[]): Tally {
  const tally = new Map<string, number>();
  for (const span of spans) {
    for (const [found] of code.slice(...span).matchAll(new RegExp(WORD_OR_NUMBER, 'gu'))) {
      tally.set(found, (tally.get(found) ?? 0) + 1);
    }
  }
  return tally;
}

function countOf(code: string, pieces: readonly Span[], [from, to]: Span): Count {
  const on = pieces.map(([start, end]): Span => [Math.max(start, from), Math.min(end, to)]);
  const off = pieces.flatMap(([start, end]): readonly Span[] => [
    [start, Math.min(end, from)],
    [Math.max(start, to), end],
  ]);
  return { on: tallyOf(code, on), off: tallyOf(code, off) };
}

const countIn = (tally: Tally, key: string): number => tally.get(key) ?? 0;

const departed = (
  before: Count,
  after: Count,
  [from, to]: readonly [keyof Count, keyof Count],
): readonly string[] =>
  [...before[from].keys()].filter(
    (key) =>
      countIn(after[from], key) < countIn(before[from], key) &&
      countIn(after[to], key) > countIn(before[to], key),
  );

const crossingOf = (before: Count, after: Count): Crossing => ({
  out: departed(before, after, ['on', 'off']),
  in: departed(before, after, ['off', 'on']),
});

function replacedPieces(rewrite: Rewrite): Pieces {
  return {
    before: rewrite.fixes.map(({ range }) => range),
    after: rewrite.fixes.map((fix): Span => {
      const start = startInOutput(rewrite, fix);
      return [start, start + fix.text.length];
    }),
  };
}

function untouchedPieces({ file, fixes }: Rewrite, [from, to]: Span): Pieces {
  const starts = [0, ...fixes.map(({ range }) => range[1])];
  const parts = starts.flatMap((start, index) => {
    const end = fixes[index]?.range[0] ?? file.text.length;
    const part: Span = [Math.max(start, from), Math.min(end, to)];
    return part[0] < part[1] ? [{ part, shift: shiftOf(fixes.slice(0, index)) }] : [];
  });
  return {
    before: parts.map(({ part }) => part),
    after: parts.map(({ part: [start, end], shift }): Span => [start + shift, end + shift]),
  };
}

const isWord = (key: string): boolean => !NUMBER_START.test(key);

function movesGovernedCode(rewrite: Rewrite, remark: Remark): boolean {
  const { file, lines, output, outputLines } = rewrite;
  const at = offsetInOutput(rewrite, remark.span[0]);
  const line = governedLine(file.text, lines, remark);
  const outputLine = governedLine(output, outputLines, movedRemark(remark, at));
  if (textAt(file.text, line) === textAt(output, outputLine)) return false;
  const zone: Span = line ?? [file.text.length, file.text.length];
  const replaced = replacedPieces(rewrite);
  const untouched = untouchedPieces(rewrite, zone);
  const before = countOf(rewrite.code, [...replaced.before, ...untouched.before], zone);
  const after = countOf(
    rewrite.outputCode,
    [...replaced.after, ...untouched.after],
    outputLine ?? [output.length, output.length],
  );
  const crossing = crossingOf(before, after);
  const words = [...before.on.keys()].filter(isWord);
  const emptied = words.length > 0 && !words.some((word) => after.on.has(word));
  return crossing.out.length > 0 || crossing.in.some(isWord) || emptied;
}

function movesAcross(rewrite: Rewrite, remark: Remark, at: number): boolean {
  const pieces = replacedPieces(rewrite);
  const before = countOf(rewrite.code, pieces.before, [remark.span[0], Infinity]);
  const after = countOf(rewrite.outputCode, pieces.after, [at, Infinity]);
  const crossing = crossingOf(before, after);
  return crossing.out.length > 0 || crossing.in.length > 0;
}

function changesHeldRange(rewrite: Rewrite, owner: Fix, remark: Remark): boolean {
  const tail = rewrite.file.text.slice(remark.span[0], owner.range[1]);
  if (!owner.text.endsWith(tail)) return true;
  const at = startInOutput(rewrite, owner) + owner.text.length - tail.length;
  return movesAcross(rewrite, remark, at);
}

const lacksDisable = ({ file }: Rewrite, owner: Fix, enable: Remark): boolean =>
  !file.remarks.some(
    (remark) =>
      isDirective(remark) &&
      !governsOneLine(remark) &&
      !ENABLE_DIRECTIVE.test(remark.value) &&
      covers(owner.range, remark.span) &&
      remark.span[1] <= enable.span[0],
  );

function losesScope(rewrite: Rewrite, remark: Remark): boolean {
  const owner = rewrite.fixes.find(({ range }) => covers(range, remark.span));
  if (owner === undefined) {
    return governsOneLine(remark)
      ? movesGovernedCode(rewrite, remark)
      : movesAcross(rewrite, remark, offsetInOutput(rewrite, remark.span[0]));
  }
  if (governsOneLine(remark)) return changesHeldLine(rewrite, owner, remark);
  return ENABLE_DIRECTIVE.test(remark.value)
    ? lacksDisable(rewrite, owner, remark)
    : changesHeldRange(rewrite, owner, remark);
}

export function movesDirective(file: ReadFile, fixes: readonly Fix[]): boolean {
  const directives = file.remarks.filter(isDirective);
  if (directives.length === 0) return false;
  const rewrite = rewriteOf(file, fixes);
  return directives.some((remark) => cutsDirective(rewrite, remark) || losesScope(rewrite, remark));
}
