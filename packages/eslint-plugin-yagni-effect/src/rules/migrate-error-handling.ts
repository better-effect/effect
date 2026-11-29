import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites Effect error handling (catchTag(s), catch, mapError, result, catchCause, exit) into better-effect. */
export const migrateErrorHandlingRule: YagniRule = defineYagniRule({
  name: 'migrate-error-handling',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect error handling combinators with recover, orElse and settle.',
      url: guideUrl('error-handling'),
    },
    messages: {
      autoRecover: 'Replace this call with `recover(x, { Tag: handler })`; see `#error-handling`.',
      autoOrElse: 'Replace this call with `orElse`; see `#error-handling`.',
      autoMapError: 'Replace this call with `mapError`; see `#error-handling`.',
      autoAsResult: 'Replace this call with `asResult`; see `#error-handling`.',
      suggestRecoverFail: 'This handler fails, so it must become an op; see `#error-handling`.',
      opHandler: 'Wrap the failure in a failing op.',
      suggestCatchCause:
        'Rewrite this `catchCause` into a `settle` body; see `#compensation-settle`.',
      suggestExit: 'Replace `Effect.exit` with `settle`; see `#error-handling`.',
      settleBody: 'Rewrite into a body that uses `settle`.',
      manualErrorHandling:
        'This error handling form has no automatic migration; see `#error-handling`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
