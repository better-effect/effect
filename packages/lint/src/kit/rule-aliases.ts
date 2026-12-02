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
