import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `no-empty-catch`. */
export interface NoEmptyCatchOptions {
  /** A comment inside the block that starts with this text, followed by more text, makes the block intentional. */
  readonly allowMarker: string;
}

/** Default of `allowMarker`. */
export const DEFAULT_ALLOW_MARKER = 'intentional:';

/** Default options (stub: the visitor is empty until GREEN, T-915). */
export const DEFAULT_NO_EMPTY_CATCH_OPTIONS: NoEmptyCatchOptions = {
  allowMarker: DEFAULT_ALLOW_MARKER,
};

/** Reports an empty `catch` block and suggests rethrowing the caught error. */
export const noEmptyCatchRule: YagniRule = defineYagniRule({
  name: 'no-empty-catch',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { allowMarker: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report an empty catch block that swallows the error.' },
    messages: {
      emptyCatch:
        'A `catch` block is empty or swallows the error, so the outcome is lost. Fix: handle the error (convert it with `recover` by tag), or rethrow it.',
      rethrow: 'The caught error is dropped. Fix: rethrow it with `throw` and the caught name.',
    },
  },
  defaultOptions: [DEFAULT_NO_EMPTY_CATCH_OPTIONS],
  createOnce: () => ({}),
});
