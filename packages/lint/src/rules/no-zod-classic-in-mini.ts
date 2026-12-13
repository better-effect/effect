import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noZodClassicInMiniRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-zod-classic-in-mini',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report a classic zod import next to zod/mini, and a classic method on a mini schema.',
      },
      messages: {},
    },
    defaultOptions: [],
    createOnce: () => ({
      ImportDeclaration: () => notImplemented(),
      CallExpression: () => notImplemented(),
    }),
  }),
);
