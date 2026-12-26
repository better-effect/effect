import { notImplemented } from '@better-effect/kernel';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

export const noGenericAirlockRule: YagniRule = Object.freeze(
  withEslintCreate('no-generic-airlock', {
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report an exported border function that runs any callback through an airlock.',
      },
      messages: {},
    },
    createOnce() {
      return notImplemented();
    },
  }),
);
