import type { Node } from '@oxlint/plugins';
import { asNode, isRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { typeTestOf } from '../kit/type-flags.ts';
import {
  DEFAULT_RECIPE_OPTIONS,
  failuresProperties,
  isRecipeCall,
  RECIPE_OPTION_PROPERTIES,
} from './no-unmapped-failure/recipe.ts';
import type { RecipeOptions } from './no-unmapped-failure/recipe.ts';
import { messagesOf } from '../catalogue.ts';

export { DEFAULT_RECIPE_DIRS, DEFAULT_ROUTE_FUNCTIONS } from './no-unmapped-failure/recipe.ts';

/** Options of `no-unmapped-failure`. */
export type NoUnmappedFailureOptions = RecipeOptions;

/** Default options of the rule: the repository's route functions and recipe directories. */
export const DEFAULT_NO_UNMAPPED_FAILURE_OPTIONS: NoUnmappedFailureOptions = DEFAULT_RECIPE_OPTIONS;

/** Reports a `failures` map of a route recipe whose type was widened (`any`, `Record<string, ...>`); needs types. */
export const noUnmappedFailureRule: YagniRule = Object.freeze(
  defineYagniRule({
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
      messages: messagesOf('no-unmapped-failure'),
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
          const isAny =
            services === undefined ? undefined : typeTestOf(services.checker, 'getAnyType');
          if (services === undefined || isAny === undefined) return;
          for (const property of failuresProperties(node)) {
            const value = property['value'];
            if (!isRecord(value)) continue;
            const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(value)));
            if (isAny(type) || type.getStringIndexType() !== undefined) {
              context.report({ node: asNode(property), messageId: 'widenedFailures' });
            }
          }
        },
      };
    },
  }),
);
