import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites Effect concurrency (forEach, all, race, timeout) into better-effect `all`, `race` and `timeout`. */
export const migrateConcurrencyRule: YagniRule = defineYagniRule({
  name: 'migrate-concurrency',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect forEach, all, race and timeout with all, race and timeout.',
      url: guideUrl('concurrency'),
    },
    messages: {
      autoAll: 'Replace this call with `all`; see `#concurrency`.',
      autoRace: 'Replace this call with `race`; see `#concurrency`.',
      autoTimeoutOrElse: 'Replace this call with `timeout(op, ms, { orElse })`; see `#timeout`.',
      suggestTimeout: 'The failure type becomes `Timeout`; see `#timeout`.',
      timeout: 'Rewrite into `timeout(op, ms)`.',
      suggestSpreadIterable: 'The iterable is not an array; spread it before `.map`.',
      spreadIterable: 'Spread the iterable into an array before `.map`.',
      manualConcurrency: 'This concurrency form has no automatic migration; see `#concurrency`.',
      manualFork: 'Use `scope` and `s.spawn` instead of fibers; see `#concurrency`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
