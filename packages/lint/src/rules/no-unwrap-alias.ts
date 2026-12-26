import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noUnwrapAliasRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unwrap-alias',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            unwrapModules: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report an export of unwrap under another name.' },
      messages: {},
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
