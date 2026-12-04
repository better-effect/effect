import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noWeakmapSideTableRule: YagniRule = defineYagniRule({
  name: 'no-weakmap-side-table',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report a module-level WeakMap or WeakSet side table.' },
    messages: { sideTable: '', disableWithoutDecision: '' },
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
