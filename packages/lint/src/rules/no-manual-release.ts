import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Methods treated as a manual release of a lease, permit or resource handle. */
export const DEFAULT_RELEASE_METHODS: readonly string[] = [
  'release',
  'dispose',
  '[Symbol.dispose]',
  '[Symbol.asyncDispose]',
];

/** Options of `no-manual-release`. */
export interface NoManualReleaseOptions {
  /** Method names that count as a manual release (a custom list replaces the default). */
  readonly methods?: readonly string[];
}

/** Reports a hand-written release of a handle that a `using` or `await using` block already owns (stub: empty visitor until GREEN, T-949). */
export const noManualReleaseRule: YagniRule = defineYagniRule({
  name: 'no-manual-release',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { methods: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a manual release of a lease, permit or resource handle.' },
    messages: {
      manualRelease:
        '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped. Fix: Declare it with `using` or `await using` and let the scope release it',
      removeManualRelease:
        'The block that declares the binding already releases it. Fix: Delete the manual call',
    },
  },
  defaultOptions: [{ methods: DEFAULT_RELEASE_METHODS }],
  createOnce: () => ({}),
});
