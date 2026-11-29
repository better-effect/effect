import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites `Effect.tryPromise` / `Effect.try` / `Effect.promise` / `Effect.callback` into `fromPromise`. */
export const migratePromiseInteropRule: YagniRule = defineYagniRule({
  name: 'migrate-promise-interop',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect promise interop constructors with fromPromise.',
      url: guideUrl('promise-interop'),
    },
    messages: {
      autoFromPromise: 'Replace this call with `fromPromise(f, mapError)`; see `#promise-interop`.',
      suggestFromPromise:
        'This call has no `catch`; `fromPromise` needs a `mapError`; see `#promise-interop`.',
      fromPromiseDefaultError: 'Use `fromPromise(f, (cause) => cause)`.',
      suggestCallback:
        'Wrap this callback in `fromPromise` and `new Promise`; see `#promise-interop`.',
      callbackToPromise: 'Rewrite the callback into `fromPromise` with `new Promise`.',
      manualCallback: 'This callback has no automatic migration; see `#promise-interop`.',
      manualCatchEffect:
        'A `catch` that returns an Effect has no automatic migration; see `#promise-interop`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
