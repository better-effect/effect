import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * Rewrites Effect Schema values, decoding and issue reads into `zod/mini` and `@better-effect/schema` (T-1505).
 * Stub: the RED commit registers the rule and its messages; the visitors come with T-1506.
 */
export const migrateSchemaRule: YagniRule = defineYagniRule({
  name: 'migrate-schema',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect Schema with zod/mini values and @better-effect/schema decoding.',
      url: guideUrl('rule-migrate-schema'),
    },
    messages: messagesOf('migrate-schema'),
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
