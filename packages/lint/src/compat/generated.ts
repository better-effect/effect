import type { CatalogueRow } from '../catalogue.ts';

/**
 * The name of a rule that is generated from one row of the compat table.
 * @see https://better-effect.dev/api/lint/CompatRuleName
 */
export type CompatRuleName =
  | 'no-legacy-sequential-concurrency'
  | 'no-legacy-airlock-no-retry'
  | 'no-legacy-build-not-retried'
  | 'no-legacy-fixed-window'
  | 'no-legacy-wire-tag'
  | 'no-legacy-tag-kind-codec'
  | 'no-legacy-unbounded-capacity'
  | 'no-legacy-unbounded-retry';

export const COMPAT_ROWS: readonly CatalogueRow[] = Object.freeze([]);

export const COMPAT_RULE_MARKERS: Readonly<Record<CompatRuleName, string>> = Object.freeze({
  'no-legacy-sequential-concurrency':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: sequential-concurrency)',
  'no-legacy-airlock-no-retry':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: airlock-no-retry)',
  'no-legacy-build-not-retried':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: build-not-retried)',
  'no-legacy-fixed-window':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: fixed-window)',
  'no-legacy-wire-tag':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: wire-tag)',
  'no-legacy-tag-kind-codec':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: tag-kind-codec)',
  'no-legacy-unbounded-capacity':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-capacity)',
  'no-legacy-unbounded-retry':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-retry)',
});
