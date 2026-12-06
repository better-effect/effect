import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node } from '@oxlint/plugins';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { findUndeclaredUses } from '../kit/undeclared-uses.ts';
import type { UndeclaredUse } from '../kit/undeclared-uses.ts';
import { messagesOf } from '../catalogue.ts';

function messageIdOf(kind: UndeclaredUse['kind']): 'undeclaredError' | 'undeclaredDep' {
  switch (kind) {
    case 'error':
      return 'undeclaredError';
    case 'dep':
      return 'undeclaredDep';
    default:
      return kind satisfies never;
  }
}

const createNoUndeclaredUseRule = (): YagniRule =>
  defineYagniRule({
    name: 'no-undeclared-use',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description: 'Report a use() whose sub-op needs a failure or dep the op does not declare.',
      },
      messages: messagesOf('no-undeclared-use'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      'Program:exit'(program: Node): void {
        const services = getTypedServices(context);
        if (services === undefined) return;
        const file = services.toTsNode(program).getSourceFile();
        for (const { kind, name, callNode } of findUndeclaredUses(services.program, file)) {
          const [argument] = callNode.arguments;
          if (argument === undefined) continue;
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(argument.getStart(file)),
              end: context.sourceCode.getLocFromIndex(argument.getEnd()),
            },
            messageId: messageIdOf(kind),
            data: { name },
          });
        }
      },
    }),
  });

const withEslintCreate = (rule: YagniRule): YagniRule => {
  eslintCompatPlugin({ rules: { 'no-undeclared-use': rule } });
  return rule;
};

export const noUndeclaredUseRule: YagniRule = Object.freeze(
  withEslintCreate(createNoUndeclaredUseRule()),
);
