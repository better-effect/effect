import { notImplemented } from '@better-effect/kernel';

export interface AllowListEntry {
  readonly name: string;
  readonly until: string;
  readonly reason: string;
}

export interface ParsedAllowList {
  readonly entries: readonly AllowListEntry[];
  readonly errors: readonly string[];
}

export type AllowListVerdict =
  | { readonly kind: 'not-listed' }
  | { readonly kind: 'warning'; readonly entry: AllowListEntry }
  | { readonly kind: 'error'; readonly entry: AllowListEntry };

export const parseAllowList: (text: string, source: string) => ParsedAllowList = notImplemented;
export const allowListVerdict: (
  name: string,
  entries: readonly AllowListEntry[],
  today: string,
) => AllowListVerdict = notImplemented;
export const utcDate: (now: Date) => string = notImplemented;
