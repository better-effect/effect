/**
 * Rule ids that were renamed by DL-95, old name to new name (names without the plugin namespace). Until #676 the
 * plugin keeps each old name as a deprecated alias that warns once per file and then behaves like the new rule;
 * presets list only the new names. Remove a pair when the old name is no longer needed (every row is a compat piece,
 * DL-66). Other renames get no alias before v1 (owner decision Q23).
 */
export const RULE_ALIASES: Readonly<Record<string, string>> = {
  'unique-tag': 'no-duplicate-error-name',
  'no-nonexhaustive-tag-switch': 'no-nonexhaustive-switch',
  'no-tag-class-mismatch': 'no-name-class-mismatch',
  'airlock-transient-safe': 'no-unsafe-transient',
};

/** One rule removed in favour of a core rule outside the plugin. */
export interface RuleRemoval {
  /** Id of the replacement, without a namespace (a core rule). */
  readonly replacement: string;
  /** How to configure the replacement, shown in the `removed` notice. */
  readonly fix: string;
}

/**
 * Rule ids that were removed in favour of a core rule (DL-85), old name to its replacement. The plugin keeps each old
 * name as a deprecated stand-in that reports one `removed` notice per file and judges nothing; presets list no
 * removed rule. Remove a pair when the old name is no longer needed (every row is a compat piece, DL-66).
 */
export const RULE_REMOVALS: Readonly<Record<string, RuleRemoval>> = {
  'no-empty-catch': {
    replacement: 'no-empty',
    fix: 'configure the core rule `no-empty` with `allowEmptyCatch: false`',
  },
};
