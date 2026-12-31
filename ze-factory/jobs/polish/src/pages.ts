import { DAY_MS, HOUR_MS } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { pageOf } from './entries.ts';
import type { EntryKind, PathEntry } from './entries.ts';
import type { PolishOptions } from './options.ts';

export type HoldWord = 'fix' | 'watch' | 'ask' | 'not-process' | 'dropped' | 'read';

export interface Hold {
  readonly word: HoldWord;
  readonly at: number;
}

export interface ReadPage {
  readonly page: string;
  readonly at: string;
}

export interface Sample {
  readonly kind: EntryKind;
  readonly missing: string;
  readonly issue: number;
  readonly comment: number;
  readonly at: string;
}

export interface PageCount {
  readonly page: string;
  readonly issues: number;
  readonly entries: number;
  readonly kinds: Readonly<Record<EntryKind, number>>;
  readonly samples: readonly Sample[];
}

export interface HoldState {
  readonly holds: ReadonlyMap<string, Hold>;
  readonly now: number;
  readonly options: PolishOptions;
  readonly changedSince: (time: number) => ReadonlySet<string>;
}

export interface CandidateInput extends HoldState {
  readonly entries: readonly PathEntry[];
}

export interface PagesInput extends HoldState {
  readonly candidates: readonly PageCount[];
  readonly existing: ReadonlySet<string>;
  readonly changed: ReadonlySet<string>;
}

export interface Page extends PageCount {
  readonly process: boolean;
}

export interface PageList {
  readonly take: readonly Page[];
  readonly gone: readonly string[];
  readonly rest: number;
  readonly waitingFixes: readonly string[];
}

const MARKER = 'POLISH ';
const HOLD_LINE: Readonly<RegExp> = Object.freeze(
  /^(fix|watch|ask|not-process|dropped) ([\w./-]+):/u,
);
const SAMPLES_MAX = 5;
const MISSING_MAX = 200;

const isWord = (word: string): word is HoldWord =>
  ['fix', 'watch', 'ask', 'not-process', 'dropped'].includes(word);

function markerHolds(
  comment: TrackerComment,
  folder: string,
): readonly (readonly [string, Hold])[] {
  if (!comment.trusted || !comment.body.startsWith(MARKER)) return [];
  const at = Date.parse(comment.createdAt);
  return comment.body
    .split(/\r?\n/u)
    .slice(1)
    .flatMap((line): readonly (readonly [string, Hold])[] => {
      const [, word = '', name = ''] = HOLD_LINE.exec(line) ?? [];
      const page = pageOf(name, folder);
      return isWord(word) && page !== undefined ? [[page, { word, at }]] : [];
    });
}

export function heldOf(
  markers: readonly TrackerComment[],
  read: readonly ReadPage[],
  folder: string,
): ReadonlyMap<string, Hold> {
  const found = [
    ...read.map(({ page, at }): readonly [string, Hold] => [
      page,
      { word: 'read', at: Date.parse(at) },
    ]),
    ...markers.flatMap((marker) => markerHolds(marker, folder)),
  ];
  return new Map(found.toSorted(([, a], [, b]) => a.at - b.at));
}

export function isHolding(state: HoldState, page: string, hold: Hold): boolean {
  if (!(state.now - hold.at <= state.options.holdDays * DAY_MS)) return false;
  return !state.changedSince(hold.at).has(page);
}

function counts(state: CandidateInput, entry: PathEntry): boolean {
  const { page } = entry;
  const age = state.now - Date.parse(entry.at);
  if (page === undefined || !(age < state.options.windowHours * HOUR_MS)) return false;
  const day = Math.floor(Math.max(age, 0) / DAY_MS);
  if (state.changedSince(state.now - (day + 1) * DAY_MS).has(page)) return false;
  const hold = state.holds.get(page);
  return hold === undefined || !isHolding(state, page, hold);
}

function samplesOf(entries: readonly PathEntry[]): readonly Sample[] {
  const samples = new Map<number, Sample>();
  for (const found of entries.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const { kind, issue, comment, at } = found;
    const missing = found.missing.slice(0, MISSING_MAX);
    if (!samples.has(issue)) samples.set(issue, { kind, missing, issue, comment, at });
  }
  return [...samples.values()].slice(0, SAMPLES_MAX);
}

function countOf(page: string, entries: readonly PathEntry[]): PageCount {
  const of = (kind: EntryKind): number => entries.filter((each) => each.kind === kind).length;
  return {
    page,
    issues: new Set(entries.map(({ issue }) => issue)).size,
    entries: entries.length,
    kinds: { guess: of('guess'), search: of('search'), stop: of('stop') },
    samples: samplesOf(entries),
  };
}

function byWeight(a: PageCount, b: PageCount): number {
  if (a.issues !== b.issues) return b.issues - a.issues;
  return a.entries === b.entries ? a.page.localeCompare(b.page) : b.entries - a.entries;
}

export function candidatesOf(input: CandidateInput): readonly PageCount[] {
  const pages = new Map<string, PathEntry[]>();
  for (const entry of input.entries) {
    const { page } = entry;
    if (page === undefined || !counts(input, entry)) continue;
    pages.set(page, [...(pages.get(page) ?? []), entry]);
  }
  return [...pages]
    .map(([page, entries]) => countOf(page, entries))
    .filter(({ issues }) => issues >= input.options.issuesOfPage)
    .toSorted(byWeight);
}

export function pagesOf(input: PagesInput): PageList {
  const { candidates, existing, changed, options, holds } = input;
  const isGone = ({ page }: PageCount): boolean => !existing.has(page) && changed.has(page);
  const there = candidates.filter((found) => !isGone(found));
  const waitingFixes = [...holds]
    .filter(([page, hold]) => hold.word === 'fix' && isHolding(input, page, hold))
    .toSorted(([, a], [, b]) => a.at - b.at)
    .map(([page]) => page);
  const take =
    waitingFixes.length >= options.waitingFixes ? [] : there.slice(0, options.pagesInPass);
  return {
    take: take.map((found) => ({ ...found, process: existing.has(found.page) })),
    gone: candidates.filter(isGone).map(({ page }) => page),
    rest: there.length - take.length,
    waitingFixes,
  };
}
