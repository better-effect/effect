import type { Rule } from '@oxlint/plugins';

export const MIGRATION_RULE_PREFIX = 'migrate-';

export function keepingComments(_rule: Rule): Rule {
  throw new Error('not implemented');
}
