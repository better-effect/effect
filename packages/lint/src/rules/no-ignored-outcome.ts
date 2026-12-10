import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreExportOf, coreNames, isContextCallee, opContextAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { isTestFile } from '../kit/test-file.ts';
import { declaredVariablesAt, listOf } from '../kit/node-guards.ts';
import { isCheckingReference, patternNamesKind } from './no-ignored-outcome/references.ts';
import { messagesOf } from '../catalogue.ts';

export const noIgnoredOutcomeRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-ignored-outcome',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Report a run or settle result that is dropped or never checked on kind.',
      },
      messages: messagesOf('no-ignored-outcome'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let expectOkName: string | undefined;

      const isUseCall = (call: NodeRecord): boolean => {
        const access = opContextAt(call, names);
        return access !== undefined && isContextCallee(call['callee'], access, 'use');
      };

      const isProducer = (node: unknown): boolean => {
        if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
        if (coreExportOf(node['callee'], names) === 'run') return true;
        if (!isUseCall(node) || !Array.isArray(node['arguments'])) return false;
        const inner = listOf(node['arguments'])[0];
        return (
          isRecord(inner) &&
          inner['type'] === 'CallExpression' &&
          coreExportOf(inner['callee'], names) === 'settle'
        );
      };

      const awaitedProducer = (node: unknown): node is NodeRecord =>
        isRecord(node) && node['type'] === 'AwaitExpression' && isProducer(node['argument']);

      const checkStatement = (node: Node): void => {
        const expression = asRecord(node)['expression'];
        if (!awaitedProducer(expression)) return;
        const [start, end] = rangeOf(expression);
        const suggestible = expectOkName !== undefined && isTestFile(context.filename);
        context.report({
          node: asNode(expression),
          messageId: 'ignoredOutcome',
          ...(suggestible
            ? {
                suggest: [
                  {
                    messageId: 'expectOk',
                    fix: (fixer: Fixer) =>
                      fixer.replaceTextRange(
                        [start, end],
                        `${String(expectOkName)}(${context.sourceCode.getText(asNode(expression))})`,
                      ),
                  },
                ],
              }
            : {}),
        });
      };

      const checkDeclarator = (node: Node): void => {
        const declarator = asRecord(node);
        const id = declarator['id'];
        if (!isRecord(id) || !awaitedProducer(declarator['init'])) return;
        if (id['type'] === 'ObjectPattern') {
          if (!patternNamesKind(id)) context.report({ node, messageId: 'ignoredOutcome' });
          return;
        }
        if (id['type'] !== 'Identifier') return;
        const checked = declaredVariablesAt(context.sourceCode, node).some((variable) =>
          variable.references.some((reference) =>
            isCheckingReference(asRecord(reference.identifier)),
          ),
        );
        if (!checked) context.report({ node, messageId: 'ignoredOutcome' });
      };

      return {
        Program(program: Node): void {
          names = coreNames(program);
          expectOkName = undefined;
          for (const [local, bound] of betterEffectNames(program)) {
            if (bound.pkg === 'test' && bound.name === 'expectOk') expectOkName = local;
          }
        },
        ExpressionStatement: checkStatement,
        VariableDeclarator: checkDeclarator,
      };
    },
  }),
);
