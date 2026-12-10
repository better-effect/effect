import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  airlockWrappers,
  contextAccessOf,
  coreNames,
  isAirlockCallback,
  isFunctionNode,
  isOpBody,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf } from '../kit/imports.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const PROMISE_COMBINATORS: ReadonlySet<string> = new Set([
  'all',
  'allSettled',
  'race',
  'any',
]);

function promiseCombinatorOf(
  callee: unknown,
): { readonly object: NodeRecord; readonly name: string } | undefined {
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  const object = callee['object'];
  const property = callee['property'];
  if (
    !isRecord(object) ||
    object['type'] !== 'Identifier' ||
    object['name'] !== 'Promise' ||
    callee['computed'] === true ||
    !isRecord(property) ||
    typeof property['name'] !== 'string' ||
    !PROMISE_COMBINATORS.has(property['name'])
  ) {
    return undefined;
  }
  return { object, name: property['name'] };
}

export const noPromiseAllInOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-promise-all-in-op',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Report a `Promise` combinator inside an op body; use the core combinators.',
      },
      messages: messagesOf('no-promise-all-in-op'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let wrappers: ReadonlySet<string> = new Set();

      const isShadowed = (node: NodeRecord): boolean => {
        let current = scopeOf(context, node);
        while (current !== null) {
          const variable = current.set.get('Promise');
          if (variable !== undefined && variable.defs.length > 0) return true;
          current = current.upper;
        }
        return false;
      };

      const judgeOf = (call: NodeRecord): NodeRecord | undefined => {
        let current = parentOf(call);
        while (current !== undefined) {
          if (isFunctionNode(current)) {
            if (isOpBody(current, names)) return current;
            if (isAirlockCallback(current, names, wrappers)) return undefined;
          }
          current = parentOf(current);
        }
        return undefined;
      };

      const localOf = (combinator: string): string | undefined => {
        for (const [local, imported] of names) if (imported === combinator) return local;
        return undefined;
      };

      const useArgumentText = (element: unknown, useText: string): string | undefined => {
        if (!isRecord(element) || element['type'] !== 'CallExpression') return undefined;
        const args = nodesOf(element['arguments']);
        const only = args[0];
        const callee = element['callee'];
        if (args.length !== 1 || only === undefined || only['type'] === 'SpreadElement') {
          return undefined;
        }
        if (!isRecord(callee) || context.sourceCode.getText(asNode(callee)) !== useText) {
          return undefined;
        }
        return context.sourceCode.getText(asNode(only));
      };

      const useArguments = (
        array: NodeRecord,
        useText: string | undefined,
      ): readonly string[] | undefined => {
        const elements = listOf(array['elements']);
        if (useText === undefined || elements.length === 0) return undefined;
        const texts: string[] = [];
        for (const element of elements) {
          const text = useArgumentText(element, useText);
          if (text === undefined) return undefined;
          texts.push(text);
        }
        return texts;
      };

      const rewriteOf = (
        call: NodeRecord,
        judge: NodeRecord,
        combinator: string,
      ):
        | { readonly useText: string; readonly local: string; readonly texts: readonly string[] }
        | undefined => {
        const local = localOf(combinator);
        const args = nodesOf(call['arguments']);
        const array = args[0];
        const useText = contextAccessOf(judge)?.text;
        const texts =
          args.length === 1 && array !== undefined && array['type'] === 'ArrayExpression'
            ? useArguments(array, useText)
            : undefined;
        if (local === undefined || texts === undefined || useText === undefined) return undefined;
        return { useText, local, texts };
      };

      return {
        Program(program: Node): void {
          names = coreNames(program);
          wrappers = airlockWrappers(program, names);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const combinator = promiseCombinatorOf(call['callee']);
          if (combinator === undefined) return;
          const { object, name } = combinator;
          const judge = judgeOf(call);
          if (judge === undefined || isShadowed(object)) return;
          const rewrite = rewriteOf(call, judge, name);
          if (rewrite === undefined) {
            context.report({ node, messageId: 'promiseCombinator' });
            return;
          }
          const { useText, local, texts } = rewrite;
          const [start, end] = span(call);
          context.report({
            node,
            messageId: 'promiseCombinator',
            suggest: [
              {
                messageId: 'useCombinator',
                fix: (fixer) =>
                  fixer.replaceTextRange(
                    [start, end],
                    `${useText}(${local}([${texts.join(', ')}]))`,
                  ),
              },
            ],
          });
        },
      };
    },
  }),
);
