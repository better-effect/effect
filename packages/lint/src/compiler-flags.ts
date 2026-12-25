import { CATALOGUE } from './catalogue.ts';
import type { CatalogueRow, CompilerFlag, CompilerFlagNeed } from './catalogue/row-types.ts';
import type { FlatConfigEntry, RuleEntry } from './presets.ts';

/**
 * The TypeScript compiler flags that a project sets, as far as the presets depend on them.
 * @see https://better-effect.dev/api/lint/CompilerFlags
 */
export type CompilerFlags = Readonly<Partial<Record<CompilerFlag, boolean>>>;

/**
 * One rule that a preset leaves out because of a compiler flag, with the reason as a text line.
 * @see https://better-effect.dev/api/lint/LeftOutRule
 */
export interface LeftOutRule {
  readonly rule: string;
  readonly flag: CompilerFlag;
  readonly line: string;
}

/**
 * The config entries that stay after the flag filter, and the rules that it left out.
 * @see https://better-effect.dev/api/lint/FlagFilteredEntries
 */
export interface FlagFilteredEntries {
  readonly entries: readonly FlatConfigEntry[];
  readonly leftOut: readonly LeftOutRule[];
}

function unmetNeeds(row: CatalogueRow, flags: CompilerFlags): readonly CompilerFlagNeed[] {
  return (row.requires ?? []).filter((need) => (flags[need.flag] ?? false) !== need.value);
}

function lineOf(rule: string, need: CompilerFlagNeed): string {
  return need.value
    ? `${rule} is left out: it needs ${need.flag} on; set "${need.flag}": true in compilerOptions to turn it on`
    : `${rule} is left out: ${need.flag} is on, so the compiler already requires what this rule checks`;
}

function leftOutOf(rule: string, needs: readonly CompilerFlagNeed[]): readonly LeftOutRule[] {
  return needs.map((need) => ({ rule, flag: need.flag, line: lineOf(rule, need) }));
}

function nameOf(rule: string): string {
  return rule.slice(rule.lastIndexOf('/') + 1);
}

/**
 * Removes the rules that do not fit the compiler flags of a project from a list of config entries.
 * @see https://better-effect.dev/api/lint/filterByCompilerFlags
 */
export function filterByCompilerFlags(
  entries: readonly FlatConfigEntry[],
  flags: CompilerFlags,
  rows: readonly CatalogueRow[] = CATALOGUE,
): FlagFilteredEntries {
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const leftOut: LeftOutRule[] = [];
  const kept: FlatConfigEntry[] = [];
  for (const entry of entries) {
    const rules = Object.entries(entry.rules);
    const remaining: [string, RuleEntry][] = [];
    for (const [rule, setting] of rules) {
      const row = rowById.get(nameOf(rule));
      const needs = row === undefined ? [] : unmetNeeds(row, flags);
      if (needs.length === 0) remaining.push([rule, setting]);
      else leftOut.push(...leftOutOf(rule, needs));
    }
    if (rules.length === 0 || remaining.length > 0) {
      kept.push(
        remaining.length === rules.length
          ? entry
          : { ...entry, rules: Object.fromEntries(remaining) },
      );
    }
  }
  return Object.freeze({ entries: Object.freeze(kept), leftOut: Object.freeze(leftOut) });
}
