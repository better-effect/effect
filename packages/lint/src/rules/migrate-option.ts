import type { Fixer, Node } from '@oxlint/plugins';
import { asNode } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { guideUrl } from '../mapping.ts';
import { collectFindings } from './migrate-option/collect.ts';

export const migrateOptionRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-option',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace Effect Option with T | undefined, or with a some/none data union.',
        url: guideUrl('rule-migrate-option'),
      },
      messages: messagesOf('migrate-option'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      'Program:exit'(program: Node): void {
        for (const finding of collectFindings(context, program)) {
          const edit = finding.edit;
          context.report({
            node: asNode(finding.node),
            messageId: finding.messageId,
            ...(edit === undefined
              ? {}
              : {
                  fix: (fixer: Fixer) => fixer.replaceTextRange([edit.start, edit.end], edit.text),
                }),
          });
        }
      },
    }),
  }),
);
