import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_RECIPE_OPTIONS, RECIPE_OPTION_PROPERTIES } from './no-unmapped-failure/recipe.ts';
import type { RecipeOptions } from './no-unmapped-failure/recipe.ts';

export { DEFAULT_RECIPE_DIRS, DEFAULT_ROUTE_FUNCTIONS } from './no-unmapped-failure/recipe.ts';

/** Options of `no-unmapped-failure`. */
export type NoUnmappedFailureOptions = RecipeOptions;

/** Default options (stub: the visitor is empty until GREEN, T-985). */
export const DEFAULT_NO_UNMAPPED_FAILURE_OPTIONS: NoUnmappedFailureOptions = DEFAULT_RECIPE_OPTIONS;

/** Reports a `failures` map of a route recipe whose type was widened (`any`, `Record<string, ...>`); needs types. */
export const noUnmappedFailureRule: YagniRule = defineYagniRule({
  name: 'no-unmapped-failure',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: RECIPE_OPTION_PROPERTIES,
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a widened `failures` map in a route recipe.' },
    messages: {
      widenedFailures:
        '`failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check. Fix: remove the cast and add the missing tag entry.',
    },
  },
  defaultOptions: [DEFAULT_NO_UNMAPPED_FAILURE_OPTIONS],
  createOnce: () => ({}),
});
