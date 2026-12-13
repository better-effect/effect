import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { KnownSource } from '../kit/mixed-sources.ts';

export const RATE_LIMITER_SOURCES: readonly KnownSource[] = Object.freeze([]);

export const mixedRateLimitersRule: () => YagniRule = notImplemented;

export const noMixedRateLimitersRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-mixed-rate-limiters',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a package that imports more than one rate limiter.' },
      messages: {},
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
