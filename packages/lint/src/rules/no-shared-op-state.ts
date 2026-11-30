import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Collection methods that count as a write to the binding they are called on. */
export const DEFAULT_MUTATING_METHODS: readonly string[] = [
  'set',
  'add',
  'delete',
  'clear',
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
];

/** Options of `no-shared-op-state`. */
export interface NoSharedOpStateOptions {
  /** Method names that mutate a collection; a given list replaces the default. */
  readonly mutatingMethods: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-941). */
export const DEFAULT_NO_SHARED_OP_STATE_OPTIONS: NoSharedOpStateOptions = {
  mutatingMethods: DEFAULT_MUTATING_METHODS,
};

/** Reports a write from an op body to state that outlives one run. */
export const noSharedOpStateRule: YagniRule = defineYagniRule({
  name: 'no-shared-op-state',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          mutatingMethods: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report writes from an op body to module-level or captured state.' },
    messages: {
      sharedOpState:
        'An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data. Fix: keep the state inside the op body, or put it in a handle created in a `wire` factory.',
    },
  },
  defaultOptions: [DEFAULT_NO_SHARED_OP_STATE_OPTIONS],
  createOnce: () => ({}),
});
