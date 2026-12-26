import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noRaceWithSleepRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-race-with-sleep',
    meta: { type: 'suggestion', schema: [], messages: {} },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
