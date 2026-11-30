import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `marker` option: the prefix a justification comment must start with. */
export const DEFAULT_SAFE_MARKER = 'safe:';

/**
 * Red stub (T-805 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose placeholder id `found` becomes `transientUnjustified` plus `transientNotLiteral`).
 * The rule stays dormant until core wave B ships the `transient` airlock option.
 */
export const airlockTransientSafeRule: YagniRule = defineYagniRule({
  name: 'airlock-transient-safe',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { marker: { type: 'string' } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require a justification comment next to every airlock `transient` entry.',
    },
    messages: {
      transientUnjustified:
        '`transient` lists an error that is not known to be safe to repeat, so a retry could repeat a side effect. Fix: Justify it in a comment next to the entry, or remove it from `transient`.',
      transientNotLiteral:
        '`transient` is not a literal list, so the rule cannot check each error. Fix: Write the errors out in an array literal, each with a justification comment.',
    },
  },
  defaultOptions: [{ marker: DEFAULT_SAFE_MARKER }],
  createOnce: () => ({}),
});
