import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `name-your-ops`. */
export interface NameYourOpsOptions {
  /** Demand the factory argument `op('name')`; a named body function no longer counts. */
  readonly requireNameArgument: boolean;
}

/** Default of `requireNameArgument`: core `op()` takes no name argument yet. */
export const DEFAULT_REQUIRE_NAME_ARGUMENT = false;

/** Default options (stub: the visitor is empty until GREEN, T-939). */
export const DEFAULT_NAME_YOUR_OPS_OPTIONS: NameYourOpsOptions = {
  requireNameArgument: DEFAULT_REQUIRE_NAME_ARGUMENT,
};

/** Reports an op that has neither a name argument nor a named body function. */
export const nameYourOpsRule: YagniRule = defineYagniRule({
  name: 'name-your-ops',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { requireNameArgument: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require every op to have a name for traces and stack frames.' },
    messages: {
      unnamedOp:
        "An op has no name, so traces and stack frames show an anonymous function. Fix: pass a name (`op('chargeCard')(...)`) or use a named function as the body.",
      nameFromBinding:
        'The constant that holds the op already has a good name. Fix: use `{{name}}` as the name of the op.',
    },
  },
  defaultOptions: [DEFAULT_NAME_YOUR_OPS_OPTIONS],
  createOnce: () => ({}),
});
