import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** One signal-taking function the rule knows about. */
export interface SignalFunction {
  readonly name: string;
  readonly module?: string;
  readonly option?: 'signal' | 'abortSignal';
  readonly argIndex?: number;
}

/** Default of the `functions` option: the cancellable calls the rule knows without type information. */
export const DEFAULT_FUNCTIONS: readonly SignalFunction[] = [
  { name: 'fetch', argIndex: 1, option: 'signal' },
  { name: 'setTimeout', module: 'node:timers/promises', argIndex: 2, option: 'signal' },
  { name: 'request', module: 'node:http', option: 'signal' },
  { name: 'request', module: 'node:https', option: 'signal' },
  { name: 'send', argIndex: 1, option: 'abortSignal' },
];

/**
 * Red stub (T-797 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet because its catalogue row is
 * still a backlog row (the catalogue spec requires every registered rule to have a built row).
 */
export const forwardSignalRule: YagniRule = defineYagniRule({
  name: 'forward-signal',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          functions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                module: { type: 'string' },
                option: { enum: ['signal', 'abortSignal'] },
                argIndex: { type: 'integer', minimum: 0 },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Require cancellable calls inside an op or airlock callback to receive the run signal.',
    },
    messages: {
      missingSignal:
        'This call can be cancelled but the run signal is not passed, so cancelling will not stop it. Fix: add `{ signal }` to the call options (options go last).',
      addSignal: 'Pass the run signal in the call options.',
    },
  },
  defaultOptions: [{ functions: DEFAULT_FUNCTIONS }],
  createOnce: () => ({}),
});
