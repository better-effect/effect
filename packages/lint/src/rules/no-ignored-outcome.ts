import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames } from '../kit/be-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreExportOf, coreNames, opContextAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { isTestFile } from '../kit/test-file.ts';
import { isCheckingReference, patternNamesKind } from './no-ignored-outcome/references.ts';

/** Reports a dropped or never-checked result of `run` or `settle`. */
export const noIgnoredOutcomeRule: YagniRule = defineYagniRule({
  name: 'no-ignored-outcome',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a run or settle result that is dropped or never checked on kind.',
    },
    messages: {
      ignoredOutcome:
        'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost. Fix: handle every `kind`, pass the result on, or in a test wrap it in `expectOk`.',
      expectOk:
        'A test drops the result of `run` or `settle`. Fix: wrap the awaited call in `expectOk(...)`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let expectOkName: string | undefined;

    /** `use(...)` / `ctx.use(...)` through the context of the enclosing op body. */
    const isUseCall = (call: NodeRecord): boolean => {
      const access = opContextAt(call, names);
      const callee = call['callee'];
      if (access === undefined || !isRecord(callee)) return false;
      if (access.kind === 'destructured') {
        return callee['type'] === 'Identifier' && callee['name'] === access.name;
      }
      const object = callee['object'];
      const property = callee['property'];
      return (
        callee['type'] === 'MemberExpression' &&
        callee['computed'] !== true &&
        isRecord(object) &&
        object['name'] === access.name &&
        isRecord(property) &&
        property['name'] === 'use'
      );
    };

    /** `run(...)` or `use(settle(...))`. */
    const isProducer = (node: unknown): boolean => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
      if (coreExportOf(node['callee'], names) === 'run') return true;
      if (!isUseCall(node) || !Array.isArray(node['arguments'])) return false;
      const inner = (node['arguments'] as readonly unknown[])[0];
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
      const checked = context.sourceCode
        .getDeclaredVariables(
          node as unknown as Parameters<typeof context.sourceCode.getDeclaredVariables>[0],
        )
        .some((variable) =>
          variable.references.some((reference) =>
            isCheckingReference(reference.identifier as unknown as NodeRecord),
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
});
