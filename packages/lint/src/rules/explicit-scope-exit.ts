import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/**
 * Red stub (T-807 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row: severity `error`, fix `suggestion`, message id `missingOnExit`).
 */
export const explicitScopeExitRule: YagniRule = defineYagniRule({
  name: 'explicit-scope-exit',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [],
    docs: { description: 'Require every `scope(...)` call to state `onExit` (`abort` or `join`).' },
    messages: {
      missingOnExit:
        "A `scope` call does not state `onExit`, so how it ends its children is a silent default. Fix: Pass `{ onExit: 'abort' }` (aborts children still running, then waits, like Effect) or `{ onExit: 'join' }` (waits for them).",
      addOnExitAbort: "State `onExit: 'abort'` (abort the children still running, then wait).",
      addOnExitJoin: "State `onExit: 'join'` (wait for the children).",
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
