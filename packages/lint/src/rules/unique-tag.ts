import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Registry scope of `unique-tag`: one key per package, or one key for the whole workspace. */
export type UniqueTagScope = 'package' | 'workspace';

/** Options of `unique-tag`. */
export interface UniqueTagOptions {
  /** Where a tag must be unique. */
  readonly scope: UniqueTagScope;
}

/** Default of `scope`. */
export const DEFAULT_UNIQUE_TAG_SCOPE: UniqueTagScope = 'package';

/** Default options (stub: the visitor is empty until GREEN, T-905). */
export const DEFAULT_UNIQUE_TAG_OPTIONS: UniqueTagOptions = { scope: DEFAULT_UNIQUE_TAG_SCOPE };

/** Reports a failure class whose tag string an earlier class already uses. */
export const uniqueTagRule: YagniRule = defineYagniRule({
  name: 'unique-tag',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { scope: { enum: ['package', 'workspace'] } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require every failure class to have its own tag string.' },
    messages: {
      duplicateTag:
        'Two failure classes use the same tag string, so they merge in `recover` and on the wire. Fix: rename one class; the tag equals the class name.',
    },
  },
  defaultOptions: [DEFAULT_UNIQUE_TAG_OPTIONS],
  createOnce: () => ({}),
});
