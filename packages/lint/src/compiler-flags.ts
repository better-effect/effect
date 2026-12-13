import { notImplemented } from '@better-effect/kernel';
import { CATALOGUE } from './catalogue.ts';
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

const notImplementedFilterByCompilerFlags: (
  entries: readonly FlatConfigEntry[],
  flags: CompilerFlags,
  rows?: readonly CatalogueRow[],
) => FlagFilteredEntries = notImplemented;

export function filterByCompilerFlags(
  entries: readonly FlatConfigEntry[],
  flags: CompilerFlags,
  rows: readonly CatalogueRow[] = CATALOGUE,
): FlagFilteredEntries {
  return notImplementedFilterByCompilerFlags(entries, flags, rows);
}
