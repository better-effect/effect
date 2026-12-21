import { EVERY_EXPORT, mixedSourcesRule } from '../kit/mixed-sources.ts';
import type { KnownSource } from '../kit/mixed-sources.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'no-mixed-breakers';

export const BREAKER_SOURCES: readonly KnownSource[] = Object.freeze([
  Object.freeze({ module: '@better-effect/schedule', exports: Object.freeze(['breaker']) }),
  Object.freeze({ module: 'opossum', exports: Object.freeze([EVERY_EXPORT]) }),
  Object.freeze({ module: 'brakes', exports: Object.freeze([EVERY_EXPORT]) }),
  Object.freeze({
    module: 'cockatiel',
    exports: Object.freeze([
      'circuitBreaker',
      'CircuitBreakerPolicy',
      'ConsecutiveBreaker',
      'CountBreaker',
      'SamplingBreaker',
    ]),
  }),
]);

export function mixedBreakersRule(): YagniRule {
  return mixedSourcesRule({
    name: RULE_NAME,
    messageId: 'mixedBreakers',
    description: 'Report a package that imports more than one circuit breaker.',
    sources: BREAKER_SOURCES,
  });
}

export const noMixedBreakersRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, mixedBreakersRule()),
);
