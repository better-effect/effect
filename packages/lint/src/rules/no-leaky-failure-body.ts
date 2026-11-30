import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  DEFAULT_RECIPE_DIRS,
  DEFAULT_ROUTE_FUNCTIONS,
  RECIPE_OPTION_PROPERTIES,
} from './no-unmapped-failure/recipe.ts';

/** Failure fields that must not reach a client; a given list replaces this one. */
export const DEFAULT_SENSITIVE_FIELDS: readonly string[] = [
  'cause',
  'stack',
  'sql',
  'query',
  'token',
  'secret',
  'password',
];

/** Options of `no-leaky-failure-body`. */
export interface NoLeakyFailureBodyOptions {
  /** Sensitive field names, in reporting order. */
  readonly sensitiveFields: readonly string[];
  /** Route function names recognised as recipe calls. */
  readonly routeFunctions: readonly string[];
  /** Directory names whose modules export recipe functions. */
  readonly recipeDirs: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-987). */
export const DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS: NoLeakyFailureBodyOptions = {
  sensitiveFields: DEFAULT_SENSITIVE_FIELDS,
  routeFunctions: DEFAULT_ROUTE_FUNCTIONS,
  recipeDirs: DEFAULT_RECIPE_DIRS,
};

/** Reports a numeric status entry in a route recipe whose failure carries a sensitive field; needs types. */
export const noLeakyFailureBodyRule: YagniRule = defineYagniRule({
  name: 'no-leaky-failure-body',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: {
          sensitiveFields: { type: 'array', items: { type: 'string' } },
          ...RECIPE_OPTION_PROPERTIES,
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a numeric status entry that sends a sensitive failure field.' },
    messages: {
      leakyFailureBody:
        'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`. Fix: write a mapper that picks the public fields.',
    },
  },
  defaultOptions: [DEFAULT_NO_LEAKY_FAILURE_BODY_OPTIONS],
  createOnce: () => ({}),
});
