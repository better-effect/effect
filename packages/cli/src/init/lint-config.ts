import type { CatalogueRow, LeftOutRule } from '@better-effect/lint';

export interface LintConfigPlan {
  readonly tier: string;
  readonly text: string;
  readonly evidence: readonly string[];
  readonly leftOut: readonly LeftOutRule[];
}

export function planLintConfig(directory: string, rows?: readonly CatalogueRow[]): LintConfigPlan {
  throw notImplemented(directory, rows);
}
