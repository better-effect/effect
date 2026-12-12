import type { Node } from '@oxlint/plugins';
import { asRecord } from '../kit/ast.ts';
import { createCoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Asks the author to confirm every core `race` call: it means first to settle, not first success. */
export const raceSemanticsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'race-semantics',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: {
        description:
          'Report core `race`, which means first to settle, where Effect code meant first success.',
      },
      messages: messagesOf('race-semantics'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);

      return {
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          if (!core.isImported(asRecord(node)['callee'], 'race')) return;
          context.report({ node, messageId: 'raceSemantics' });
        },
      };
    },
  }),
);
