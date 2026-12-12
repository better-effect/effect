import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, rangeOf } from '../kit/ast.ts';
import { droppedCallOf } from '../kit/call-shapes.ts';
import {
  contextAccessOf,
  coreNames,
  enclosingFunction,
  isContextCallee,
  opBodyAt,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Requires the op context `fail(...)` call to be returned. */
export const noFailWithoutReturnRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-fail-without-return',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: { description: 'Require the op context fail call to be returned.' },
      messages: messagesOf('no-fail-without-return'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();

      const check = (node: Node): void => {
        const statement = asRecord(node);
        const found = droppedCallOf(statement);
        if (found === undefined) return;
        const { expression, call: dropped } = found;
        const body = opBodyAt(statement, names);
        if (body === undefined) return;
        const access = contextAccessOf(body, 'fail');
        if (access === undefined || !isContextCallee(dropped['callee'], access, 'fail')) return;
        const [start, end] = rangeOf(expression);
        const fixable = enclosingFunction(statement) === body;
        context.report({
          node: asNode(expression),
          messageId: 'failNotReturned',
          ...(fixable
            ? {
                fix: (fixer: Fixer) =>
                  fixer.replaceTextRange(
                    [start, end],
                    `return ${context.sourceCode.getText(asNode(dropped))}`,
                  ),
              }
            : {}),
        });
      };

      return {
        Program(program: Node): void {
          names = coreNames(program);
        },
        ExpressionStatement: check,
      };
    },
  }),
);
