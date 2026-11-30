import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * Red stub (T-7xx RED-SPEC): the rule is registered so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation.
 */
export const migrateLoggingRule: YagniRule = defineYagniRule({
  name: 'migrate-logging',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect log calls and logger layers with the log port.',
      url: guideUrl('logging'),
    },
    messages: messagesOf('migrate-logging'),
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
