export interface LineRange {
  readonly from: number;
  readonly to: number;
}

export interface Hunk {
  readonly before: LineRange;
  readonly after: LineRange;
}

export interface ReportedFinding {
  readonly rule: string;
  readonly messageID: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface Occurrence {
  readonly rule: string;
  readonly messageID: string;
  readonly message: string;
  readonly line: number;
  readonly first: number;
  readonly last: number;
  readonly column: number;
  readonly text: string;
}

const HUNK_HEADER = Object.freeze(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u);

const LINTER_LINE_BREAK = Object.freeze(/\r\n|[\n\r\u2028\u2029]/gu);

function rangeOf(start = '0', count = '1'): LineRange {
  const from = count === '0' ? Number(start) + 1 : Number(start);
  return { from, to: from + Number(count) };
}

export function hunksOf(diff: string): readonly Hunk[] {
  return diff.split('\n').flatMap((line) => {
    const header = HUNK_HEADER.exec(line);
    if (header === null) return [];
    return [{ before: rangeOf(header[1], header[2]), after: rangeOf(header[3], header[4]) }];
  });
}

export function occurrencesOf(
  text: string,
  reported: readonly ReportedFinding[],
): readonly Occurrence[] {
  const starts = [0];
  for (const lineBreak of text.matchAll(LINTER_LINE_BREAK)) {
    starts.push(lineBreak.index + lineBreak[0].length);
  }
  const textUntil = (line: number, column: number): string =>
    text.slice(0, (starts[line - 1] ?? text.length) + column - 1);
  return reported.map(({ rule, messageID, message, line, column, endLine, endColumn }) => {
    const upToStart = textUntil(line, column);
    const upToEnd = textUntil(endLine, endColumn);
    const covered = upToEnd.slice(upToStart.length).split('\n');
    return {
      rule,
      messageID,
      message,
      line,
      first: upToStart.split('\n').length,
      last: upToEnd.split('\n').length,
      column: upToStart.length - upToStart.lastIndexOf('\n'),
      text: covered.map((part) => part.trim()).join('\n'),
    };
  });
}

function lineBefore(hunks: readonly Hunk[], line: number): number | undefined {
  let shift = 0;
  for (const { before, after } of hunks) {
    if (line < after.from) break;
    if (line < after.to) return undefined;
    shift = before.to - after.to;
  }
  return line + shift;
}

function unchangedStart(hunks: readonly Hunk[], found: Occurrence): number | undefined {
  const start = lineBefore(hunks, found.first);
  if (start === undefined) return undefined;
  for (let line = found.first + 1; line <= found.last; line += 1) {
    if (lineBefore(hunks, line) !== start + line - found.first) return undefined;
  }
  return start;
}

const isSameReport = (old: Occurrence, found: Occurrence): boolean =>
  old.rule === found.rule && old.messageID === found.messageID && old.message === found.message;

const isRetainedAt = (start: number, old: Occurrence, found: Occurrence): boolean =>
  isSameReport(old, found) &&
  old.first === start &&
  old.last - old.first === found.last - found.first &&
  old.column === found.column;

const isTouching = (range: LineRange, { first, last }: Occurrence): boolean =>
  first < range.to && last >= range.from;

const isRetainedIn = (hunks: readonly Hunk[], old: Occurrence, found: Occurrence): boolean =>
  isSameReport(old, found) &&
  old.text === found.text &&
  hunks.some(({ before, after }) => isTouching(before, old) && isTouching(after, found));

export function newOccurrences(
  before: readonly Occurrence[],
  after: readonly Occurrence[],
  hunks: readonly Hunk[],
): readonly Occurrence[] {
  const unmatched = [...before];
  const takeOld = (matches: (old: Occurrence) => boolean): boolean => {
    const at = unmatched.findIndex(matches);
    if (at === -1) return false;
    unmatched.splice(at, 1);
    return true;
  };
  const changed = after.filter((found) => {
    const start = unchangedStart(hunks, found);
    return start === undefined || !takeOld((old) => isRetainedAt(start, old, found));
  });
  return changed.filter((found) => !takeOld((old) => isRetainedIn(hunks, old, found)));
}
