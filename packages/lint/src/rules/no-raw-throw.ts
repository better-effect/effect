import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node } from '@oxlint/plugins';
import { asRecord } from '../kit/ast.ts';
import { coreNames } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { reportedThrow } from './no-throw-in-op.ts';

function noRawThrow(): YagniRule {
  const rule = defineYagniRule({
    name: 'no-raw-throw',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a throw statement; call panic instead.' },
      messages: messagesOf('no-raw-throw'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      return {
        Program(program: Node): void {
          names = coreNames(program);
        },
        ThrowStatement(node: Node): void {
          if (reportedThrow(asRecord(node), names)) return;
          context.report({ node, messageId: 'rawThrow' });
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'no-raw-throw' }, rules: { 'no-raw-throw': rule } });
  return rule;
}

export const noRawThrowRule: YagniRule = Object.freeze(noRawThrow());
