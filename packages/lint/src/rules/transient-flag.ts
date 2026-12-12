import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const transientFlagRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'transient-flag',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description: 'Report an airlock classify class that does not declare transient.',
      },
      messages: {
        transientUndeclared:
          '`{{name}}` can be returned by an airlock `classify` and does not declare `transient`, so nobody has decided whether the call may be repeated. Fix: Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`',
      },
    },
    defaultOptions: [],
    createOnce: () => notImplemented(),
  }),
);
