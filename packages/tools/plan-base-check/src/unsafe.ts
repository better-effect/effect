import path from 'node:path';

export interface PlanLine {
  readonly text: string;
  readonly fenced: boolean;
  readonly measured: boolean;
  readonly section: number;
}

const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/);
const HEADING: Readonly<RegExp> = Object.freeze(/^(#{1,6})\s+(.*)$/);
const MEASURED_TITLE: Readonly<RegExp> = Object.freeze(
  /\b(?:measure\w*|unconverted|not measured)\b/i,
);
const LOOSE_LINE: Readonly<RegExp> = Object.freeze(
  /\blines? `?\d|#L\d|\.[A-Za-z0-9]+:\d+(?:-\d+)?`?(?:,|\/|\s*&|\s+and)\s*`?:?\d/i,
);
const OTHER_TREE: Readonly<RegExp> = Object.freeze(
  /\bon (?:the|this) branch\b|\bafter (?:the|this) (?:change|merge|step|patch)\b|(?:\bat|@)\s*`?[0-9a-f]{7,40}\b/i,
);
const NUMBER: Readonly<RegExp> = Object.freeze(/\d/);
const NO_LEVEL = 7;

interface Place {
  readonly fenced: boolean;
  readonly section: number;
  readonly level: number;
}

function placeAfter(place: Place, line: string): Place {
  if (FENCE.test(line)) return { ...place, fenced: !place.fenced };
  const title = place.fenced ? null : HEADING.exec(line.trimEnd());
  if (title === null) return place;
  const [, marks = '', words = ''] = title;
  const own = MEASURED_TITLE.test(words) ? marks.length : NO_LEVEL;
  return {
    fenced: false,
    section: place.section + 1,
    level: marks.length <= place.level ? own : place.level,
  };
}

export function planLinesOf(text: string): readonly PlanLine[] {
  const lines: PlanLine[] = [];
  let place: Place = { fenced: false, section: 0, level: NO_LEVEL };
  for (const line of text.split('\n')) {
    const next = placeAfter(place, line);
    lines.push({
      text: line,
      fenced: place.fenced || next.fenced,
      measured: next.level !== NO_LEVEL,
      section: next.section,
    });
    place = next;
  }
  return lines;
}

function isNameChar(char: string | undefined): boolean {
  return char !== undefined && /[\w@/-]/.test(char);
}

export function namesFile(line: string, file: string): boolean {
  for (let at = line.indexOf(file); at !== -1; at = line.indexOf(file, at + 1)) {
    if (!isNameChar(line[at - 1]) && !isNameChar(line[at + file.length])) return true;
  }
  return false;
}

function speaksOf(line: string, file: string): boolean {
  return namesFile(line, file) || namesFile(line, path.posix.basename(file));
}

function hasValue(line: string): boolean {
  return NUMBER.test(line.replaceAll(/`[^`]*`/g, ''));
}

export function measuredLineOf(lines: readonly PlanLine[], file: string): string | undefined {
  return lines.some(({ text, measured }) => measured && speaksOf(text, file) && hasValue(text))
    ? 'the plan holds a measured value of it that no tool can measure again'
    : undefined;
}

export function looseLineOf(lines: readonly PlanLine[], file: string): string | undefined {
  const sections = new Set(
    lines.filter(({ text }) => speaksOf(text, file)).map(({ section }) => section),
  );
  return lines.some(
    ({ text, section, fenced }) => !fenced && sections.has(section) && LOOSE_LINE.test(text),
  )
    ? 'the plan names a line number of it in a form that no tool can move'
    : undefined;
}

export function quotedLineOf(
  lines: readonly PlanLine[],
  names: (line: string) => boolean,
): string | undefined {
  return lines.some(({ text, fenced }) => names(text) && (fenced || OTHER_TREE.test(text)))
    ? 'the plan names a moved line of it in a quoted block or on another commit'
    : undefined;
}
