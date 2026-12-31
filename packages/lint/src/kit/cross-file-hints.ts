// Contract between the CLI importer scan and the rules that take its result as options.
/** What other modules do with the exports of one module; both lists are sorted and without duplicates. */
export interface RuleHints {
  /** Exports whose call result is passed as the deps argument of a provide or run. */
  readonly providedDepsExports: readonly string[];
  /** Exports that are cache constructions read with `yield*` in another module. */
  readonly memoExports: readonly string[];
}
