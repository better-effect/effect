import type { RuleHints } from '@better-effect/lint';

/** Reads how the importers of each module use its exports; keys of the result are the exporting modules. */
export function scanImporters(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, RuleHints> {
  throw new Error(`not implemented: ${String(sources.size)} sources`);
}
