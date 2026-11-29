import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `allowedBases` option: base classes that are already tagged or deliberately plain. */
export const DEFAULT_ALLOWED_BASES: readonly string[] = ['Timeout', 'OpFailure'];

/** Requires failure classes to extend `Tagged(tag)` with a tag equal to the class name. */
export const errorExtendsTaggedRule: YagniRule = defineYagniRule({
  name: 'error-extends-tagged',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { allowedBases: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require failure classes to extend Tagged with a tag equal to the class name.',
    },
    messages: {
      tagMismatch: 'The tag of this failure class must equal the class name.',
      extendsError: 'A failure class must extend `Tagged(tag)`, not an error class directly.',
      notTagged: 'This class still extends an Effect tagged error; migrate it to `Tagged(tag)`.',
      renameTag: 'Replace the tag with the class name.',
      extendTagged: "Extend `Tagged('<ClassName>')<{}>` instead.",
    },
  },
  defaultOptions: [{ allowedBases: DEFAULT_ALLOWED_BASES }],
  createOnce: () => ({}),
});
