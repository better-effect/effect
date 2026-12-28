import { EVERY_EXPORT, mixedSourcesRule } from '../kit/mixed-sources.ts';
import type { KnownSource } from '../kit/mixed-sources.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'no-mixed-rate-limiters';

export const RATE_LIMITER_SOURCES: readonly KnownSource[] = Object.freeze([
  Object.freeze({ module: '@better-effect/schedule', exports: Object.freeze(['limiter']) }),
  Object.freeze({ module: 'bottleneck', exports: Object.freeze([EVERY_EXPORT]) }),
  Object.freeze({
    module: 'limiter',
    exports: Object.freeze(['RateLimiter', 'TokenBucket']),
  }),
  Object.freeze({ module: 'p-throttle', exports: Object.freeze([EVERY_EXPORT]) }),
  Object.freeze({ module: 'rate-limiter-flexible', exports: Object.freeze([EVERY_EXPORT]) }),
]);

export function mixedRateLimitersRule(): YagniRule {
  return mixedSourcesRule({
    name: RULE_NAME,
    messageId: 'mixedRateLimiters',
    description: 'Report a package that imports more than one rate limiter.',
    sources: RATE_LIMITER_SOURCES,
  });
}

export const noMixedRateLimitersRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, mixedRateLimitersRule()),
);
