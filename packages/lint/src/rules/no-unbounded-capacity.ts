import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Whether an unbounded `concurrency` option is checked too; off by default. */
export const DEFAULT_FLAG_CONCURRENCY = false;

/** Options of `no-unbounded-capacity`. */
export interface NoUnboundedCapacityOptions {
  /** Also report an unbounded `concurrency` option of a better-effect call. */
  readonly flagConcurrency?: boolean;
}

/** Reports an `Infinity` capacity on a channel, topic or semaphore (stub: empty visitor until GREEN, T-963). */
export const noUnboundedCapacityRule: YagniRule = defineYagniRule({
  name: 'no-unbounded-capacity',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { flagConcurrency: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report an Infinity capacity on a channel, topic or semaphore.' },
    messages: {
      unboundedCapacity:
        '`Infinity` capacity on a channel, topic or semaphore hides a memory risk. Fix: Write a number, or justify `Infinity` in a comment',
    },
  },
  defaultOptions: [{ flagConcurrency: DEFAULT_FLAG_CONCURRENCY }],
  createOnce: () => ({}),
});
