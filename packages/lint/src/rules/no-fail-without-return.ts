import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import { contextAccessOf, coreNames, enclosingFunction, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** True when the callee is the context `fail`: the destructured (maybe renamed) binding or `<ctx>.fail`. */
function isFailCallee(callee: unknown, access: OpContextAccess): boolean {
  if (!isRecord(callee)) return false;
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
    property['name'] === 'fail'
  );
}

/** Requires the op context `fail(...)` call to be returned. */
export const noFailWithoutReturnRule: YagniRule = defineYagniRule({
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
      const expression = statement['expression'];
      if (!isRecord(expression)) return;
      const dropped =
        expression['type'] === 'UnaryExpression' && expression['operator'] === 'void'
          ? expression['argument']
          : expression;
      if (!isRecord(dropped) || dropped['type'] !== 'CallExpression') return;
      const body = opBodyAt(statement, names);
      if (body === undefined) return;
      const access = contextAccessOf(body, 'fail');
      if (access === undefined || !isFailCallee(dropped['callee'], access)) return;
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
});
