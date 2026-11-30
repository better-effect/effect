import type { Node } from '@oxlint/plugins';
import { asNode, isRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import {
  DEFAULT_RECIPE_OPTIONS,
  failuresProperties,
  isRecipeCall,
  RECIPE_OPTION_PROPERTIES,
} from './no-unmapped-failure/recipe.ts';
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
  createOnce: (context) => {
    let options: RecipeOptions = DEFAULT_RECIPE_OPTIONS;
    return {
      before(): void {
        [options] = readOptions<readonly [RecipeOptions]>(context, [DEFAULT_RECIPE_OPTIONS]);
      },
      CallExpression(node: Node): void {
        if (!isRecipeCall(node, options)) return;
        const services = getTypedServices(context);
        if (services === undefined) return;
        for (const property of failuresProperties(node)) {
          const value = property['value'];
          if (!isRecord(value)) continue;
          const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(value)));
          // TypeFlags.Any is 1; a string index signature turns the record into an open map.
          if ((type.flags & 1) !== 0 || type.getStringIndexType() !== undefined) {
            context.report({ node: asNode(property), messageId: 'widenedFailures' });
          }
        }
      },
    };
  },
});
