export const REQUIRED_LINES: readonly string[] = Object.freeze([
  'Who',
  'What',
  'Where',
  'When',
  'Why',
  'How',
]);

export interface PlanProblem {
  readonly line: number;
  readonly guide: 'plan' | 'block';
  readonly message: readonly string[];
}

export interface PlanLine {
  readonly number: number;
  readonly text: string;
}

export interface FileBlock {
  readonly name: string;
  readonly line: number;
  readonly lines: readonly PlanLine[];
}

export interface Criterion {
  readonly line: number;
  readonly text: string;
}

interface OpenBlock extends FileBlock {
  readonly lines: PlanLine[];
}

interface OpenCriterion {
  readonly line: number;
  readonly parts: string[];
}

export const LINE_BREAK: Readonly<RegExp> = Object.freeze(/\r?\n/);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*```/);
const SECTION_HEADING: Readonly<RegExp> = Object.freeze(/^## (.*)$/);
const HOW_TITLE: Readonly<RegExp> = Object.freeze(/\bHow\b/);
const CRITERIA_TITLE: Readonly<RegExp> = Object.freeze(/acceptance criteria/i);
const BLOCK_END: Readonly<RegExp> = Object.freeze(/^#{1,3}\s/);
const BLOCK_HEADING: Readonly<RegExp> = Object.freeze(/^### (.+)$/);
const LINE_SUFFIX: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/);
const PATH_LIKE: Readonly<RegExp> = Object.freeze(/\/|\w\.\w/);
const BLOCK_LINE: Readonly<RegExp> = Object.freeze(
  /^(?:[-*+]\s+)?(?:\*\*)?((?:Who|What|Where|When|Why|How)(?:\/(?:Who|What|Where|When|Why|How))*)(?:\*\*)?:\s*\S/,
);
const LIST_ITEM: Readonly<RegExp> = Object.freeze(/^(?:[-*+]|\d+\.) (.*)$/);
const HEADING: Readonly<RegExp> = Object.freeze(/^#{1,6}\s/);
const COLUMN_ZERO: Readonly<RegExp> = Object.freeze(/^\S/);
const CRITERION_WORDS: readonly (readonly [string, Readonly<RegExp>])[] = Object.freeze([
  Object.freeze(['Given', Object.freeze(/\bgiven\b/i)] as const),
  Object.freeze(['When', Object.freeze(/\bwhen\b/i)] as const),
  Object.freeze(['Then', Object.freeze(/\bthen\b/i)] as const),
]);
const CODE_SPAN: Readonly<RegExp> = Object.freeze(/`[^`]*`/);
const PLACEHOLDER: Readonly<RegExp> = Object.freeze(/<!--|PC-xx|EA-xx|T-xxxx|#…|(?:^|\s)…(?:\s|$)/);

export function outsideFences(text: string): readonly PlanLine[] {
  const lines: PlanLine[] = [];
  let fenced = false;
  for (const [index, line] of text.split(LINE_BREAK).entries()) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced) lines.push({ number: index + 1, text: line });
  }
  return lines;
}

function sectionLines(lines: readonly PlanLine[], title: Readonly<RegExp>): readonly PlanLine[] {
  let inside = false;
  return lines.filter((line) => {
    const heading = SECTION_HEADING.exec(line.text)?.[1];
    if (heading !== undefined) inside = title.test(heading);
    return inside;
  });
}

function openBlock(line: PlanLine): OpenBlock | undefined {
  const heading = BLOCK_HEADING.exec(line.text)?.[1];
  const name = heading?.replaceAll('`', '').trim().replace(LINE_SUFFIX, '');
  if (name === undefined || !PATH_LIKE.test(name)) return undefined;
  return { name, line: line.number, lines: [] };
}

export function fileBlocks(lines: readonly PlanLine[]): readonly FileBlock[] {
  const blocks: OpenBlock[] = [];
  let open: OpenBlock | undefined;
  for (const line of sectionLines(lines, HOW_TITLE)) {
    if (BLOCK_END.test(line.text)) {
      open = openBlock(line);
      if (open !== undefined) blocks.push(open);
    } else {
      open?.lines.push(line);
    }
  }
  return blocks;
}

export function missingLines(block: FileBlock): readonly string[] {
  const labels = new Set(
    block.lines.flatMap((line) => BLOCK_LINE.exec(line.text)?.[1]?.split('/') ?? []),
  );
  return REQUIRED_LINES.filter((label) => !labels.has(label));
}

function endsCriterion(text: string, afterBlank: boolean): boolean {
  return HEADING.test(text) || (afterBlank && COLUMN_ZERO.test(text));
}

function criterionOf({ line, parts }: OpenCriterion): Criterion {
  const words = parts.map((part) => part.trim()).filter((part) => part !== '');
  return { line, text: words.join(' ').replaceAll('**', '') };
}

export function criteria(lines: readonly PlanLine[]): readonly Criterion[] {
  const found: OpenCriterion[] = [];
  let open: OpenCriterion | undefined;
  let afterBlank = false;
  for (const { number, text } of sectionLines(lines, CRITERIA_TITLE)) {
    const item = LIST_ITEM.exec(text)?.[1];
    if (item !== undefined) {
      open = { line: number, parts: [item] };
      found.push(open);
    } else if (endsCriterion(text, afterBlank)) {
      open = undefined;
    } else {
      open?.parts.push(text);
    }
    afterBlank = text.trim() === '';
  }
  return found.map((criterion) => criterionOf(criterion));
}

export function missingWords(criterion: Criterion): readonly string[] {
  return CRITERION_WORDS.filter(([, pattern]) => !pattern.test(criterion.text)).map(
    ([word]) => word,
  );
}

export function placeholderLines(lines: readonly PlanLine[]): readonly PlanLine[] {
  return lines.filter((line) => PLACEHOLDER.test(line.text.split(CODE_SPAN).join('')));
}
