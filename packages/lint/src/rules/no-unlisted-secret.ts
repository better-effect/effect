import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a secret wrapped in a config schema whose path is not in the `secrets` option of `config(...)`. */
export const noUnlistedSecretRule: YagniRule = defineYagniRule({
  name: 'no-unlisted-secret',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a wrapped config secret whose path is not listed in `secrets`.',
    },
    messages: {
      unlistedSecret:
        'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it. Fix: add the path to `config(..., { secrets })`.',
      addSecretPath:
        'The path `{{path}}` is missing from the `secrets` option. Fix: add it to `secrets`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
