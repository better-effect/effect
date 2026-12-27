import { section } from './sections.ts';

export interface FolderFiles {
  readonly folder: string;
  readonly files: readonly string[];
}

interface NumberedLine {
  readonly at: number;
  readonly line: string;
}

const TITLE = Object.freeze(/^# \S/u);
const FENCE = Object.freeze(/^\s*(`{3,}|~{3,})/u);
const TABLE_LINE = Object.freeze(/^\s*\|.*\|\s*$/u);
const STEP_NUMBER = Object.freeze(/^(\d+)\. /u);
const LIST_LINE = Object.freeze(/^(?:- |\d+\. )/mu);
const NAME_PART = Object.freeze(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.md)?$/u);
const PLACEHOLDER = Object.freeze(/[<>*{}$…]|\.\.\./u);
const LINE_OR_ANCHOR = Object.freeze(/(?::\d+|#.*)$/u);
const README = 'README.md';
const ROUTE_TITLE = '# Route: ';
const FLOW_TAGS: readonly string[] = Object.freeze(['when', 'do', 'then']);

export function linesOutsideFences(text: string): readonly NumberedLine[] {
  const lines: NumberedLine[] = [];
  let fence: string | undefined;
  for (const [index, line] of text.split('\n').entries()) {
    const marker = FENCE.exec(line)?.[1];
    if (fence === undefined && marker === undefined)
      lines.push({ at: index + 1, line: line.replace(/\r$/u, '') });
    else if (fence === undefined) fence = marker;
    else if (marker?.startsWith(fence) === true) fence = undefined;
  }
  return lines;
}

export function titleProblems(file: string, text: string): readonly string[] {
  const titles = linesOutsideFences(text).filter(({ line }) => TITLE.test(line));
  if (titles[0]?.at !== 1) return [`${file}:1 is no title line`];
  return titles.slice(1).map(({ at }) => `${file}:${String(at)} is a second title`);
}

export function routeTitleProblems(file: string, text: string): readonly string[] {
  return text.startsWith(ROUTE_TITLE) ? [] : [`${file}:1 does not start with "Route:"`];
}

export function tableProblems(file: string, text: string): readonly string[] {
  const row = linesOutsideFences(text).find(({ line }) => TABLE_LINE.test(line));
  return row === undefined ? [] : [`${file}:${String(row.at)} is a table row`];
}

export function nameProblems(file: string): readonly string[] {
  const parts = file.split('/').slice(1);
  return parts.every((part) => part === README || NAME_PART.test(part))
    ? []
    : [`${file} is not in lower case with hyphens`];
}

export function stepNumberProblems(file: string, text: string): readonly string[] {
  const steps = (section(text, 'steps') ?? '')
    .split('\n')
    .flatMap((line) => STEP_NUMBER.exec(line.trim())?.[1] ?? []);
  const at = steps.findIndex((step, index) => step !== String(index + 1));
  return at === -1 ? [] : [`${file}: step ${String(at + 1)} has the number ${steps[at] ?? ''}`];
}

export function emptyDoProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'do');
  return body === undefined || LIST_LINE.test(body) ? [] : [`${file}: the do section has no step`];
}

export function flowTagProblems(file: string, text: string): readonly string[] {
  return FLOW_TAGS.filter((tag) => section(text, tag) !== undefined).map(
    (tag) => `${file}: a knowledge file has ${tag} tags`,
  );
}

export function pathProblems(file: string, text: string, input: FolderFiles): readonly string[] {
  const starts = `${input.folder}/`;
  const exists = (named: string): boolean =>
    input.files.some((each) => each === named || each.startsWith(`${named.replace(/\/$/u, '')}/`));
  return text.split('\n').flatMap((line, index) =>
    [...line.matchAll(/`([^`\s]+)(?=`)/gu)]
      .map(([, named = '']) => named)
      .filter((named) => named.startsWith(starts) && !named.endsWith('.md'))
      .map((named) => named.replace(LINE_OR_ANCHOR, ''))
      .filter((named) => !PLACEHOLDER.test(named) && !exists(named))
      .map((named) => `${file}:${String(index + 1)} names ${named}`),
  );
}
