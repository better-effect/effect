import type { Node } from '@oxlint/plugins';

/** Route function names recognised as recipe calls; a given list replaces this one. */
export const DEFAULT_ROUTE_FUNCTIONS: readonly string[] = ['opRoute', 'opHandler'];

/** Directory names whose modules export recipe functions; a given list replaces this one. */
export const DEFAULT_RECIPE_DIRS: readonly string[] = ['airlocks'];

/** Recipe recognition options shared by `no-unmapped-failure` and `no-leaky-failure-body`. */
export interface RecipeOptions {
  readonly routeFunctions: readonly string[];
  readonly recipeDirs: readonly string[];
}

/** Default recipe options. */
export const DEFAULT_RECIPE_OPTIONS: RecipeOptions = {
  routeFunctions: DEFAULT_ROUTE_FUNCTIONS,
  recipeDirs: DEFAULT_RECIPE_DIRS,
};

/** Schema fragment of the two recipe options. */
export const RECIPE_OPTION_PROPERTIES = {
  routeFunctions: { type: 'array', items: { type: 'string' } },
  recipeDirs: { type: 'array', items: { type: 'string' } },
} as const;

/** True when `call` is a recipe call (stub: not implemented until GREEN, T-985). */
export const isRecipeCall: (call: Node, options: RecipeOptions) => boolean = () => {
  throw new Error('not implemented');
};
