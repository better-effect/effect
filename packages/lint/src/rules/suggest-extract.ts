import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Number of copies from which a repeat is reported. */
export const DEFAULT_MIN_REPEATS = 3;

/** Base or directory names of the modules that hold extracted policies (DL-42). */
export const DEFAULT_POLICY_FILES: readonly string[] = ['policies'];

/** Options of `suggest-extract`. */
export interface SuggestExtractOptions {
  /** Number of copies from which a repeat is reported. */
  readonly minRepeats: number;
  /** Base or directory names of exempt policy modules. */
  readonly policyFiles: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-947). */
export const DEFAULT_SUGGEST_EXTRACT_OPTIONS: SuggestExtractOptions = {
  minRepeats: DEFAULT_MIN_REPEATS,
  policyFiles: DEFAULT_POLICY_FILES,
};

/** Reports a wrapper combination or a raw library call that repeats and should be extracted. */
export const suggestExtractRule: YagniRule = defineYagniRule({
  name: 'suggest-extract',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: {
          minRepeats: { type: 'integer', minimum: 2 },
          policyFiles: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a repeated wrapper combination or raw library call.' },
    messages: {
      repeatedPolicy:
        'The wrapper combination `{{combination}}` appears {{count}} times. Fix: move it into a named policy in `policies.ts` and use that policy.',
      repeatedRawCall:
        'The library call `{{callee}}` appears {{count}} times outside an airlock. Fix: create an airlock for the library in `airlocks/` and call that.',
    },
  },
  defaultOptions: [DEFAULT_SUGGEST_EXTRACT_OPTIONS],
  createOnce: () => ({}),
});
