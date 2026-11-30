import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `networkCalls` option: function and member names that count as network calls. */
export const DEFAULT_NETWORK_CALLS: readonly string[] = ['fetch', 'send', 'request'];

/**
 * Red stub (T-813 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose placeholder id `found` becomes `instantNetworkRetry`).
 */
export const noInstantNetworkRetryRule: YagniRule = defineYagniRule({
  name: 'no-instant-network-retry',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { networkCalls: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report `retry` of a network call that has no delay or policy.' },
    messages: {
      instantNetworkRetry:
        'A retry of a network call has no delay, so a failing service is hit again at once. Fix: Add `delay: <milliseconds>` or a `policy` to the retry options.',
    },
  },
  defaultOptions: [{ networkCalls: DEFAULT_NETWORK_CALLS }],
  createOnce: () => ({}),
});
