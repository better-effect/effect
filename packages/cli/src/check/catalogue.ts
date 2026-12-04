import type { CheckFinding, CheckResult } from '../types.ts';

export interface CatalogueFacts {
  readonly fix: string;
}

export type CatalogueLookup = (id: string) => CatalogueFacts | undefined;

export const CATALOGUE_MISSING = 'be/catalogue-missing';

export const CATALOGUE_RULE_PREFIX = '@better-effect/';

export const AUTOFIX_KIND = 'fix';

function ruleName(rule: string): string | undefined {
  return rule.startsWith(CATALOGUE_RULE_PREFIX)
    ? rule.slice(CATALOGUE_RULE_PREFIX.length)
    : undefined;
}

function missingMessage(rule: string): string {
  return `Rule ${rule} has no row in the catalogue of @better-effect/lint, so it has no agreed message. Add a row for it to the catalogue.`;
}

export function catalogueMissingFindings(
  findings: readonly CheckFinding[],
  lookup: CatalogueLookup,
): readonly CheckFinding[] {
  const reported = new Set<string>();
  const missing: CheckFinding[] = [];
  for (const found of findings) {
    const name = ruleName(found.rule);
    if (name === undefined || reported.has(found.rule) || lookup(name) !== undefined) continue;
    reported.add(found.rule);
    missing.push({
      rule: CATALOGUE_MISSING,
      file: found.rule,
      message: missingMessage(found.rule),
    });
  }
  return missing;
}

export function autofixableCount(
  findings: readonly CheckFinding[],
  lookup: CatalogueLookup,
): number {
  let count = 0;
  for (const found of findings) {
    const name = ruleName(found.rule);
    if (name !== undefined && lookup(name)?.fix === AUTOFIX_KIND) count += 1;
  }
  return count;
}

export function withCatalogueCheck(
  result: CheckResult,
  source: {
    readonly findings: readonly CheckFinding[];
    readonly warnings: readonly CheckFinding[];
  },
  lookup: CatalogueLookup,
): CheckResult {
  const missing = catalogueMissingFindings([...source.findings, ...source.warnings], lookup);
  if (missing.length === 0) return result;
  return { ...result, findings: [...result.findings, ...missing], clean: false, exitCode: 1 };
}
