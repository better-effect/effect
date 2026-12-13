import { notImplemented } from '@better-effect/kernel';
import type { CatalogueRow, CompilerFlag } from './catalogue.ts';
import type { FlatConfigEntry } from './presets.ts';

export type CompilerFlags = Readonly<Partial<Record<CompilerFlag, boolean>>>;

export interface LeftOutRule {
  readonly rule: string;
  readonly flag: CompilerFlag;
  readonly line: string;
}

export interface FlagFilteredEntries {
  readonly entries: readonly FlatConfigEntry[];
  readonly leftOut: readonly LeftOutRule[];
}

export const filterByCompilerFlags: (
  entries: readonly FlatConfigEntry[],
  flags: CompilerFlags,
  rows?: readonly CatalogueRow[],
) => FlagFilteredEntries = notImplemented;
