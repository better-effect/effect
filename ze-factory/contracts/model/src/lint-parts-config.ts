export interface LintPartsConfig {
  readonly beside: boolean;
  readonly alone: readonly string[];
}

export const DEFAULT_LINT_PARTS: LintPartsConfig = Object.freeze({
  beside: false,
  alone: Object.freeze([]),
});
