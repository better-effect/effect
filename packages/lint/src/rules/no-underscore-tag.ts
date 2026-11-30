import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `no-underscore-tag`. */
export interface NoUnderscoreTagOptions {
  /** Tag values left to `no-effect-data-shape`; a use with one of these literals is not reported. */
  readonly ignoreTags: readonly string[];
}

/** Default of `ignoreTags`: the six Effect data-shape tags. */
export const DEFAULT_IGNORE_TAGS: readonly string[] = [
  'Some',
  'None',
  'Left',
  'Right',
  'Success',
  'Failure',
];

/** Default options (stub: the visitor is empty until GREEN, T-911). */
export const DEFAULT_NO_UNDERSCORE_TAG_OPTIONS: NoUnderscoreTagOptions = {
  ignoreTags: DEFAULT_IGNORE_TAGS,
};

/** Reports every use of the `_tag` discriminant (DL-58: `name` is the discriminant); suggests `name` on member access. */
export const noUnderscoreTagRule: YagniRule = defineYagniRule({
  name: 'no-underscore-tag',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { ignoreTags: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report the _tag discriminant; errors are told apart by name.' },
    messages: {
      underscoreTag:
        'The `_tag` field tells errors apart, but the platform `name` field is the discriminant. Fix: use `name` instead of `_tag`.',
      useName: 'This reads `_tag`. Fix: read `name` instead.',
    },
  },
  defaultOptions: [DEFAULT_NO_UNDERSCORE_TAG_OPTIONS],
  createOnce: () => ({}),
});
