import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

/** Rewrites Effect run functions (runPromise, runPromiseExit, runSync, runFork) into `runOrThrow` and `settle`. */
export const migrateRunRule: YagniRule = defineYagniRule({
  name: 'migrate-run',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect run functions with runOrThrow and settle.',
      url: guideUrl('running'),
    },
    messages: {
      autoRunOrThrow: 'Replace this run call with `runOrThrow`; see `#running`.',
      autoRunExit: 'Replace this exit run with `runOrThrow(settle(...))`; see `#running`.',
      suggestRunExit:
        'Replace this exit run with `runOrThrow(settle(...))` and review the exit usage; see `#running`.',
      settleExit: 'Rewrite the run call to `runOrThrow(settle(...))`.',
      manualRunSync:
        'An op is async and has no synchronous run: make it a plain function or await run(...); see `#running`.',
      infoOpFailureWrap:
        'runOrThrow rejects with an OpFailure whose `error` field is the original failure; check this rejection.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
