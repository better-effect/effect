/**
 * What other modules do with the exports of one module, in two sorted lists without duplicates.
 *
 * @see https://better-effect.dev/api/lint/RuleHints
 */
export interface RuleHints {
  readonly providedDepsExports: readonly string[];
  readonly memoExports: readonly string[];
}
