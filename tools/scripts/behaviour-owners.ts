import { notImplemented } from '@better-effect/kernel';

export interface LedgerEntry {
  readonly id: string;
  readonly kind: string;
  readonly beTarget: string;
  readonly upstream: string;
  readonly family: string;
}

export interface OwnerTopic {
  readonly owner: number;
  readonly pattern: string;
}

export interface OwnerPackage {
  readonly default: number;
  readonly topics?: readonly OwnerTopic[];
}

export interface OwnerRules {
  readonly aliases: Readonly<Record<string, string>>;
  readonly recipePattern: string;
  readonly families: Readonly<Record<string, string>>;
  readonly packages: Readonly<Record<string, OwnerPackage>>;
}

export type OwnerResult =
  | { readonly ok: true; readonly lists: Readonly<Record<number, readonly string[]>> }
  | { readonly ok: false; readonly problems: readonly string[] };

export const parseEntries: (text: string, file: string) => readonly LedgerEntry[] = notImplemented;

export const parseRules: (text: string) => OwnerRules | string = notImplemented;

export const ownersOf: (entries: readonly LedgerEntry[], rules: OwnerRules) => OwnerResult =
  notImplemented;

export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
