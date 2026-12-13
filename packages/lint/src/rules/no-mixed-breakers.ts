import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { KnownSource } from '../kit/mixed-sources.ts';

export const BREAKER_SOURCES: readonly KnownSource[] = Object.freeze([]);

export const mixedBreakersRule: () => YagniRule = notImplemented;

export const noMixedBreakersRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-mixed-breakers',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a package that imports more than one circuit breaker.' },
      messages: {},
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
