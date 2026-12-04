import type { Rule } from '@oxlint/plugins';

export const MIGRATION_RULE_PREFIX = 'migrate-';

export const keepingComments: (rule: Rule) => Rule = () => {
  throw new Error('not implemented');
};
