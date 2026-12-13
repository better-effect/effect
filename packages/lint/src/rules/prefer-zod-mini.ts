import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export type ZodValidator = 'zod' | 'zod/mini';

export const preferZodMiniRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'prefer-zod-mini',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: {
        description: 'Report a classic zod import in a project that uses zod/mini.',
      },
      messages: {},
    },
    defaultOptions: [],
    createOnce: () => ({
      ImportDeclaration: () => notImplemented(),
    }),
  }),
);
