import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noWildcardModuleSyntaxRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-wildcard-module-syntax',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report every import and re-export of a whole module under one name.' },
      messages: {},
    },
    defaultOptions: [],
    createOnce: () => ({
      ImportDeclaration: () => notImplemented(),
      ExportAllDeclaration: () => notImplemented(),
    }),
  }),
);
