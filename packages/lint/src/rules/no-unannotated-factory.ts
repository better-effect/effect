import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Name of the deps type the suggestion anchors a `wire` map to. */
export const DEFAULT_DEPS_TYPE_NAME = 'AppDeps';

/** Options of `no-unannotated-factory`. */
export interface NoUnannotatedFactoryOptions {
  /** Name of the deps type the suggestion uses in `satisfies Factories<...>`. */
  readonly depsTypeName?: string;
}

/** Reports a `wire` factory that reads its deps without a type anchor (stub: empty visitor until GREEN, T-953). */
export const noUnannotatedFactoryRule: YagniRule = defineYagniRule({
  name: 'no-unannotated-factory',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { depsTypeName: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a wire factory that reads its deps without a type annotation.' },
    messages: {
      unannotatedFactory:
        'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain. Fix: Add `satisfies Factories<AppDeps>` to the map',
      addSatisfies:
        'The map has no type that anchors inference of its factories. Fix: Add `satisfies Factories<AppDeps>` after the map',
    },
  },
  defaultOptions: [{ depsTypeName: DEFAULT_DEPS_TYPE_NAME }],
  createOnce: () => ({}),
});
