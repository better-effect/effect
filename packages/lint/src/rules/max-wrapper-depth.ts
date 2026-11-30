import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Deepest allowed nesting of wrapper calls (the voice decision caps it at 2). */
export const DEFAULT_MAX_WRAPPER_DEPTH = 2;

/** Options of `max-wrapper-depth`. */
export interface MaxWrapperDepthOptions {
  /** Deepest allowed nesting of wrapper calls. */
  readonly max: number;
}

/** Default options (stub: the visitor is empty until GREEN, T-945). */
export const DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS: MaxWrapperDepthOptions = {
  max: DEFAULT_MAX_WRAPPER_DEPTH,
};

/** Reports wrapper calls nested deeper than the limit. */
export const maxWrapperDepthRule: YagniRule = defineYagniRule({
  name: 'max-wrapper-depth',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { max: { type: 'integer', minimum: 1 } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report wrappers nested deeper than the limit.' },
    messages: {
      wrapperTooDeep:
        'Wrappers are nested {{depth}} deep, more than the limit of {{max}}. Fix: name the inner step as a constant, then wrap that constant.',
      extractInner:
        'The inner wrappers can be a constant of their own. Fix: move them into `const {{name}}` and wrap that constant.',
    },
  },
  defaultOptions: [DEFAULT_MAX_WRAPPER_DEPTH_OPTIONS],
  createOnce: () => ({}),
});
