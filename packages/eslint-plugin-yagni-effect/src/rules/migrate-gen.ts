import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites `Effect.gen` / `Effect.fn` generators into `op()(async (...) => ...)`. */
export const migrateGenRule: YagniRule = defineYagniRule({
  name: 'migrate-gen',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect generators and Effect types with op and Op.',
      url: guideUrl('generators'),
    },
    messages: {
      autoGen: 'Replace this Effect generator with `op()(async (...) => ...)`; see `#generators`.',
      autoEffectType:
        'Replace this Effect type with its better-effect counterpart; see `#generators`.',
      inlineSpec: 'Inline the resolved spec types instead of type queries.',
      pendingInner: 'Convert the inner generator first; see `#generators`.',
      manualGenShape: 'This generator shape has no automatic migration; see `#generators`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
