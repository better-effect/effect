import type { Node } from '@oxlint/plugins';
import { asRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

const SCOPE_BOUNDARIES: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'StaticBlock',
]);

/** True when no function-like or class static block sits between the node and the program. */
function atModuleLevel(node: NodeRecord): boolean {
  let current = parentOf(node);
  while (current !== undefined) {
    if (SCOPE_BOUNDARIES.has(String(current['type']))) return false;
    current = parentOf(current);
  }
  return true;
}

/** Reports `await`, `for await` and `await using` that run at module top level. */
export const noTopLevelAwaitRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-top-level-await',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report top-level await in a package we publish.' },
      messages: messagesOf('no-top-level-await'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const check = (node: Node, offending: boolean): void => {
        if (offending && atModuleLevel(asRecord(node))) {
          context.report({ node, messageId: 'topLevelAwait' });
        }
      };
      return {
        AwaitExpression(node: Node): void {
          check(node, true);
        },
        ForOfStatement(node: Node): void {
          check(node, asRecord(node)['await'] === true);
        },
        VariableDeclaration(node: Node): void {
          check(node, asRecord(node)['kind'] === 'await using');
        },
      };
    },
  }),
);
