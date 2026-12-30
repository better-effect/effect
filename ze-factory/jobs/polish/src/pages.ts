import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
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

export const heldOf: (
  markers: readonly TrackerComment[],
  read: readonly ReadPage[],
  folder: string,
) => ReadonlyMap<string, Hold> = () => {
  return notImplemented();
};

export const candidatesOf: (input: CandidateInput) => readonly PageCount[] = () => {
  return notImplemented();
};

export const pagesOf: (input: PagesInput) => PageList = () => {
  return notImplemented();
};
