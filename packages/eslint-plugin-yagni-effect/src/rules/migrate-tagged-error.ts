import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites `Data.TaggedError(tag)` heritage into `Tagged(tag)`. */
export const migrateTaggedErrorRule: YagniRule = defineYagniRule({
  name: 'migrate-tagged-error',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect tagged error classes with Tagged.',
      url: guideUrl('tagged-errors'),
    },
    messages: {
      autoTaggedError:
        'Extend `Tagged(tag)` instead of `Data.TaggedError(tag)`; see `#tagged-errors`.',
      suggestTaggedFromError:
        '`Data.Error` carries no tag; consider `Tagged(name)`; see `#tagged-errors`.',
      useTagged: 'Extend `Tagged` with the class name as tag.',
      manualSchemaError: '`Schema.TaggedError` has no automatic migration; see `#tagged-errors`.',
      manualTaggedClass: 'Tagged data classes have no automatic migration; see `#tagged-errors`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
