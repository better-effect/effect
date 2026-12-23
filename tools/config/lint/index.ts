import type { LintConfig } from '@better-effect/tools-lint-config';
import type { ScopeName } from './scope-names.ts';
import { BORROWED_ROWS } from './borrowed.ts';
import { OXLINT_STATICS } from './oxlint.ts';
import { RULE_OVERRIDES, RULE_SETTINGS } from './rule-settings.ts';
import { SCOPE_NAMES, SCOPE_ORDER } from './scope-names.ts';
import { DISCOVERY, STATIC_SCOPES } from './scopes.ts';

export const LINT_CONFIG: LintConfig<ScopeName> = Object.freeze({
  scopeNames: SCOPE_NAMES,
  staticScopes: STATIC_SCOPES,
  discovery: DISCOVERY,
  order: SCOPE_ORDER,
  ruleSettings: RULE_SETTINGS,
  ruleOverrides: RULE_OVERRIDES,
  borrowed: BORROWED_ROWS,
  oxlint: OXLINT_STATICS,
  topLevelScope: 'ts',
});
