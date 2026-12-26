import path from 'node:path';
import { BASE_LINE } from './plan.ts';
import { planLinesOf } from './plan-lines.ts';
import type { PlanLine } from './plan-lines.ts';

export interface Reference {
  readonly at: number;
  readonly start: number;
  readonly end: number;
  readonly path: string;
  readonly name: string;
  readonly first: number;
  readonly last: number;
  readonly dash: string;
  readonly column: string;
}

export interface References {
  readonly movable: readonly Reference[];
  readonly problems: ReadonlyMap<string, string>;
}

export const NOTE_START = 'The tool of the runner moved the base of this plan from';

export const OLD_BASE = 'Old base:';

const NAME = '[\\w@.][\\w@./-]*\\.[A-Za-z0-9]+';
const NUMBERED = `(${NAME}):(\\d+)(?:([-–—])(\\d+))?(:\\d+)?`;
const OTHER_NUMBER: Readonly<RegExp> = Object.freeze(
  new RegExp(String.raw`${NAME}(?:\(|#|@|:L)\d`),
);
const CLEAN_BEFORE: Readonly<RegExp> = Object.freeze(/^[\s`"'([{|<>,;=*“‘«]$/);
const MORE_AFTER: Readonly<RegExp> = Object.freeze(
  /^(?:\w|[-–—‒−]|\.\.|\.\d|:\w|…|[`"')\]*]*\s*(?:[,/&+;–—-]|and|or|to|through|until|plus)\s*[`"'(]*[:~#]?L?\d)/i,
);
const LOOSE: readonly Readonly<RegExp>[] = Object.freeze([
  Object.freeze(/\blines?\W{0,4}(?:(?:no|numbers?|nr|from|at|about|around|near|and)\W{1,3})*\d/i),
  Object.freeze(/\d(?:st|nd|rd|th)\s+line\b/i),
  Object.freeze(/\brows?\W{1,3}\d/i),
  Object.freeze(/#L\d/i),
  Object.freeze(/\bL\d+\b/),
  Object.freeze(/\bat\s+[`~]?\d+\b/i),
  Object.freeze(/:~?\d/),
]);
const QUOTED_LOOSE: Readonly<RegExp> = Object.freeze(
  /^\W*\d+[:-]|\blines?\W{0,4}\d|#L\d|^\W*@@ -\d/i,
);
const JSON_NUMBER: Readonly<RegExp> = Object.freeze(/"\w+":\d+/);
const VERSION: Readonly<RegExp> = Object.freeze(
  /(?<![\w.:#/(-]|\blines?\s)v?\d+\.\d+\.\d+(?:-[a-z]+(?:\.\d+)?)?(?![\w.:-]*\d)/,
);
const VALUE_AT = '\\b(?:complexity|coverage) (?:stays|remains) at \\d+\\b';
const CASE_ID = '\\[([a-z]+(?:-[a-z]+)+):\\d+\\]';
const LOG_LINE: Readonly<RegExp> = Object.freeze(
  /^\W*(?:ERROR|FAIL(?:ED|URE)?|WARN(?:ING)?)\b|^[\s>*-]*[✖✗✘×]|\b(?:error|warning) TS\d|^\s*at .+:\d+\)?$/,
);
const LOG_START: Readonly<RegExp> = Object.freeze(
  /^\s*[\w@./-]+:\d+(?::\d+)?(?::(?:\s|$)|\s+(?:- )?(?:error|warning|fail)\w*\b)/i,
);
const LINE_COLUMN: Readonly<RegExp> = Object.freeze(/\|\W*(?:lines?|line numbers?)\W*\|/i);
const COMMIT: Readonly<RegExp> = Object.freeze(
  /\b[0-9a-f]{7,40}\b|\bcommits?\b|\brevisions?\b|\bHEAD\b|\b(?:on|in|at) (?:the|this|its|that) (?:\w+ )?branch\b|\b(?:after|before) (?:the|this|that) (?:change|merge|step|patch|move|edit)\b/i,
);
const NUMBER: Readonly<RegExp> = Object.freeze(/\d/);

const LOOSE_WHY = 'the plan names a line number of it in a form that no tool can move';
const QUOTED_WHY = 'the plan names a line of it in a quoted block, a log or a longer code span';
const COMMIT_WHY = 'the plan names a line of it beside another commit';
const SHORT_WHY = 'the plan names a line of a file by a short name that fits more than one file';
const MEASURED_WHY = 'the plan holds a measured value of it that no tool can measure again';

type Resolve = (name: string) => readonly string[];

function namesIn(text: string): readonly string[] {
  return [...text.matchAll(new RegExp(NAME, 'g'))].map(([name]) => name);
}

function cleanName(name: string): string {
  return name.replace(/^(?:\.{1,2}\/)+/, '');
}

function resolverOf(text: string, files: ReadonlySet<string>): Resolve {
  const full = new Set(namesIn(text).map((name) => cleanName(name)));
  const byBase = new Map<string, string[]>();
  for (const file of files) {
    const base = path.posix.basename(file);
    const same = byBase.get(base);
    if (same === undefined) byBase.set(base, [file]);
    else same.push(file);
  }
  return (name) => {
    const clean = cleanName(name);
    if (files.has(clean)) return [clean];
    const found = (byBase.get(path.posix.basename(clean)) ?? []).filter((file) =>
      file.endsWith(`/${clean}`),
    );
    const named = found.filter((file) => full.has(file));
    return named.length === 1 ? named : found;
  };
}

function isNameChar(char: string | undefined): boolean {
  return char !== undefined && /[\w@/-]/.test(char);
}

function namesFile(line: string, file: string): boolean {
  for (let at = line.indexOf(file); at !== -1; at = line.indexOf(file, at + 1)) {
    if (!isNameChar(line[at - 1]) && !isNameChar(line[at + file.length])) return true;
  }
  return false;
}

function isQuotedPart(line: string, start: number, end: number): boolean {
  if ((line.match(/`/g) ?? []).length % 2 === 1) return true;
  const spans = [...line.matchAll(/(`+)(.+?)\1|"([^"]*)"/g)];
  return spans.some((span) => {
    const from = span.index;
    const to = from + span[0].length;
    if (start < from || end > to) return false;
    const rest = `${line.slice(from, start)}${line.slice(end, to)}`;
    return rest.replaceAll(/[`"\s]/g, '') !== '';
  });
}

interface Site {
  readonly line: PlanLine;
  readonly at: number;
  readonly dated: boolean;
  readonly resolve: Resolve;
}

interface Found {
  readonly movable: readonly Reference[];
  readonly problems: readonly (readonly [string, string])[];
}

function isLogged(text: string, { start, column }: Numbered): boolean {
  if (column !== '' && text[start - 1] !== '`') return true;
  return LOG_LINE.test(text) || LOG_START.test(text);
}

function whyFixed(site: Site, each: Numbered): string | undefined {
  const { start, end, first, last } = each;
  const { text, quoted } = site.line;
  const before = text[start - 1];
  if (quoted || isQuotedPart(text, start, end) || isLogged(text, each)) return QUOTED_WHY;
  if (before !== undefined && !CLEAN_BEFORE.test(before)) return LOOSE_WHY;
  if (last < first || MORE_AFTER.test(text.slice(end))) return LOOSE_WHY;
  return site.dated ? COMMIT_WHY : undefined;
}

type Numbered = Omit<Reference, 'path'>;

function numberedIn(line: string, at: number): readonly Numbered[] {
  return [...line.matchAll(new RegExp(NUMBERED, 'g'))].map((match) => {
    const [whole, name = '', from = '', dash = '-', to = from, column = ''] = match;
    const start = match.index;
    const end = start + whole.length;
    return { at, start, end, name, first: Number(from), last: Number(to), dash, column };
  });
}

function foundIn(site: Site): Found {
  const movable: Reference[] = [];
  const problems: (readonly [string, string])[] = [];
  for (const each of numberedIn(site.line.text, site.at)) {
    const files = site.resolve(each.name);
    const why = files.length > 1 ? SHORT_WHY : whyFixed(site, each);
    if (why === undefined) movable.push(...files.map((file) => ({ ...each, path: file })));
    else problems.push(...files.map((file) => [file, why] as const));
  }
  return { movable, problems };
}

function hasStem(file: string, word: string): boolean {
  return path.posix.basename(file).split('.').includes(word);
}

function withoutValues(text: string, changed: readonly string[]): string {
  return text
    .replaceAll(new RegExp(CASE_ID, 'g'), (whole, word: string) =>
      changed.some((file) => hasStem(file, word)) ? whole : '',
    )
    .replaceAll(new RegExp(VERSION, 'g'), '')
    .replaceAll(new RegExp(VALUE_AT, 'gi'), '');
}

function isLoose({ text: whole, quoted }: PlanLine, changed: readonly string[]): boolean {
  if (whole.startsWith(NOTE_START)) return false;
  const text = withoutValues(whole, changed);
  if (OTHER_NUMBER.test(text) || LINE_COLUMN.test(text)) return true;
  const rest = text.replaceAll(new RegExp(NUMBERED, 'g'), '').replace(JSON_NUMBER, '');
  return (quoted ? [QUOTED_LOOSE] : LOOSE).some((form) => form.test(rest));
}

function isOwnLine({ text }: PlanLine): boolean {
  return BASE_LINE.test(text) || text.startsWith(NOTE_START) || text.startsWith(OLD_BASE);
}

function datedSections(lines: readonly PlanLine[]): ReadonlySet<number> {
  return new Set(
    lines.flatMap((line) => (!isOwnLine(line) && COMMIT.test(line.text) ? [line.section] : [])),
  );
}

function filesBySection(
  lines: readonly PlanLine[],
  changed: readonly string[],
  resolve: Resolve,
): ReadonlyMap<number, ReadonlySet<string>> {
  const found = new Map<number, Set<string>>();
  const odd = changed.filter((file) => namesIn(file)[0] !== file);
  for (const { text, section } of lines) {
    const names = namesIn(text);
    const own = found.get(section) ?? new Set<string>();
    for (const file of names.flatMap((name) => resolve(name))) own.add(file);
    for (const file of odd) {
      if (namesFile(text, file) || namesFile(text, path.posix.basename(file))) own.add(file);
    }
    found.set(section, own);
  }
  return found;
}

function hasValue(line: string): boolean {
  return NUMBER.test(line.replaceAll(/`[^`]*`/g, ''));
}

interface Reading {
  readonly changed: readonly string[];
  readonly resolve: Resolve;
  readonly sections: ReadonlyMap<number, ReadonlySet<string>>;
  readonly anywhere: ReadonlySet<string>;
}

function looseFiles(line: PlanLine, { changed, sections, anywhere }: Reading): readonly string[] {
  if (!isLoose(line, changed)) return [];
  const near = line.within.flatMap((id) => [...(sections.get(id) ?? [])]);
  return near.length === 0 ? [...anywhere] : near;
}

function measuredFiles({ text, measured }: PlanLine, reading: Reading): readonly string[] {
  if (!measured || !hasValue(text)) return [];
  return [
    ...namesIn(text).flatMap((name) => reading.resolve(name)),
    ...reading.changed.filter((file) => namesFile(text, file)),
  ];
}

export function referencesOf(
  text: string,
  tracked: ReadonlySet<string>,
  changed: readonly string[],
): References {
  const lines = planLinesOf(text);
  const resolve = resolverOf(text, new Set([...tracked, ...changed]));
  const dated = datedSections(lines);
  const sections = filesBySection(lines, changed, resolve);
  const anywhere = new Set([...sections.values()].flatMap((files) => [...files]));
  const reading = { changed, resolve, sections, anywhere };
  const movable: Reference[] = [];
  const problems: (readonly [string, string])[] = [];
  for (const [at, line] of lines.entries()) {
    const site = { line, at, dated: dated.has(line.section) || isOwnLine(line), resolve };
    const found = foundIn(site);
    movable.push(...found.movable);
    problems.push(
      ...found.problems,
      ...measuredFiles(line, reading).map((file) => [file, MEASURED_WHY] as const),
      ...looseFiles(line, reading).map((file) => [file, LOOSE_WHY] as const),
    );
  }
  const isChanged = new Set(changed);
  return {
    movable,
    problems: new Map(problems.toReversed().filter(([file]) => isChanged.has(file))),
  };
}

function rangeOf({ dash, first, last }: Reference, shift: number): string {
  const start = String(first + shift);
  return last === first ? start : `${start}${dash}${String(last + shift)}`;
}

export type Write = (reference: Reference, range: (shift: number) => string) => string;

export function rewritten(
  text: string,
  references: readonly Reference[],
  write: Write,
): readonly string[] {
  return text.split('\n').map((line, at) => {
    let done = '';
    let from = 0;
    for (const each of references.filter((reference) => reference.at === at)) {
      const next = write(each, (shift) => rangeOf(each, shift));
      done += `${line.slice(from, each.start)}${next}`;
      from = each.end;
    }
    return `${done}${line.slice(from)}`;
  });
}
