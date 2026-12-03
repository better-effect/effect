// no-magic-option-values (CC-15, internal only): RED stub of #492; GREEN replaces it.
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noMagicOptionValuesRule: YagniRule = defineYagniRule({
  name: 'no-magic-option-values',
  meta: { type: 'suggestion', schema: [{ type: 'object' }], messages: {} },
  defaultOptions: [],
  createOnce: () => ({
    CallExpression(): void {
      throw new Error('not implemented');
    },
  }),
});
