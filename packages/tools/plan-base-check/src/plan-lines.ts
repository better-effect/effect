export interface PlanLine {
  readonly text: string;
  readonly quoted: boolean;
  readonly fenced: boolean;
  readonly measured: boolean;
  readonly section: number;
  readonly within: readonly number[];
}

const QUOTE: Readonly<RegExp> = Object.freeze(/^\s*>/);
const QUOTE_MARKS: Readonly<RegExp> = Object.freeze(/^(?:\s*>)+ ?/);
const LIST_ITEM: Readonly<RegExp> = Object.freeze(/^\s*(?:[-*+]|\d+[.)])\s+/);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(`{3,}|~{3,})(.*)$/);
const INDENTED: Readonly<RegExp> = Object.freeze(/^(?: {4}| {0,3}\t)/);
const HEADING: Readonly<RegExp> = Object.freeze(/^ {0,3}(#{1,6})\s+(.*)$/);
const MEASURED_TITLE: Readonly<RegExp> = Object.freeze(
  /\b(?:measure\w*|unconverted|not measured)\b/i,
);
const NO_LEVEL = 7;
const HTML_BLOCK = '<pre';
const HTML_END = '</pre>';

interface Title {
  readonly id: number;
  readonly level: number;
}

interface Place {
  readonly fence: string | undefined;
  readonly section: number;
  readonly measured: number;
  readonly titles: readonly Title[];
  readonly nested: boolean;
}

interface Marks {
  readonly marks: string;
  readonly info: string;
}

function marksOf(line: string): Marks {
  const [, marks = '', info = ''] = FENCE.exec(line) ?? [];
  return { marks, info };
}

function opened(bare: string): string | undefined {
  if (bare.includes(HTML_BLOCK)) return bare.includes(HTML_END) ? undefined : HTML_BLOCK;
  const { marks, info } = marksOf(bare.replace(LIST_ITEM, ''));
  const isInline = marks.startsWith('`') && info.includes('`');
  return marks === '' || isInline ? undefined : marks;
}

function fenceAfter(open: string | undefined, line: string): string | undefined {
  const bare = line.replace(QUOTE_MARKS, '');
  if (open === undefined) return opened(bare);
  if (open === HTML_BLOCK) return bare.includes(HTML_END) ? undefined : open;
  const { marks, info } = marksOf(bare);
  return marks.startsWith(open) && info.trim() === '' ? undefined : open;
}

function nestedAfter(nested: boolean, line: string): boolean {
  if (line.trim() === '') return nested;
  return LIST_ITEM.test(line) && (nested || !INDENTED.test(line));
}

function titled(place: Place, marks: string, words: string): Place {
  const level = marks.length;
  const own = MEASURED_TITLE.test(words) ? level : NO_LEVEL;
  const section = place.section + 1;
  return {
    fence: undefined,
    section,
    measured: level <= place.measured ? own : place.measured,
    titles: [...place.titles.filter((each) => each.level < level), { id: section, level }],
    nested: false,
  };
}

function placeAfter(place: Place, line: string): Place {
  const fence = fenceAfter(place.fence, line);
  const inside = place.fence !== undefined || fence !== undefined;
  const title = inside ? null : HEADING.exec(line.trimEnd());
  if (title !== null) return titled(place, title[1] ?? '', title[2] ?? '');
  return { ...place, fence, nested: nestedAfter(place.nested, line) };
}

export function planLinesOf(text: string): readonly PlanLine[] {
  const lines: PlanLine[] = [];
  let place: Place = {
    fence: undefined,
    section: 0,
    measured: NO_LEVEL,
    titles: [],
    nested: false,
  };
  for (const line of text.split('\n')) {
    const next = placeAfter(place, line);
    const fenced = place.fence !== undefined || next.fence !== undefined;
    const isBlock = INDENTED.test(line) && !next.nested;
    lines.push({
      text: line,
      fenced,
      quoted: fenced || QUOTE.test(line) || isBlock || line.includes(HTML_BLOCK),
      measured: next.measured !== NO_LEVEL,
      section: next.section,
      within: [next.section, ...next.titles.map(({ id }) => id)],
    });
    place = next;
  }
  return lines;
}
