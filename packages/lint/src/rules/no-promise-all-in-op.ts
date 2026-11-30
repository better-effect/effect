import type { Context, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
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

/** `Promise` statics that have a core combinator of the same name. */
export const PROMISE_COMBINATORS: ReadonlySet<string> = new Set([
  'all',
  'allSettled',
  'race',
  'any',
]);

/** Reports `Promise.all`, `allSettled`, `race` and `any` inside an op body. */
export const noPromiseAllInOpRule: YagniRule = defineYagniRule({
  name: 'no-promise-all-in-op',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a `Promise` combinator inside an op body; use the core combinators.',
    },
    messages: {
      promiseCombinator:
        '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures. Fix: Use `await use(all([...]))` (or `allSettled`, `race`, `any`).',
      useCombinator:
        'Run the ops through the core combinator instead of the `Promise` one. Fix: Replace the call with `use(<combinator>([...]))` of the matching core combinator.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let wrappers: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    /** True when `Promise` resolves to a declaration of the file (a parameter, a constant, an import). */
    const isShadowed = (node: NodeRecord): boolean => {
      let current = scopeOf(node);
      while (current !== null) {
        const variable = current.set.get('Promise');
        if (variable !== undefined && variable.defs.length > 0) return true;
        current = current.upper;
      }
      return false;
    };

    /** The context function that judges the call: the nearest op body, unless an airlock callback comes first. */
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

    /** Local name under which the core combinator is imported as a value, in source order. */
    const localOf = (combinator: string): string | undefined => {
      for (const [local, imported] of names) if (imported === combinator) return local;
      return undefined;
    };

    /** `use(<arg>)` calls of the op context, as the texts of their arguments; undefined when any element differs. */
    const useArguments = (
      array: NodeRecord,
      useText: string | undefined,
    ): readonly string[] | undefined => {
      const elements = array['elements'] as readonly (NodeRecord | null)[];
      if (useText === undefined || elements.length === 0) return undefined;
      const texts: string[] = [];
      for (const element of elements) {
        if (!isRecord(element) || element['type'] !== 'CallExpression') return undefined;
        const args = element['arguments'] as readonly NodeRecord[];
        const only = args[0];
        const callee = element['callee'];
        if (args.length !== 1 || only === undefined || only['type'] === 'SpreadElement') {
          return undefined;
        }
        if (!isRecord(callee) || context.sourceCode.getText(asNode(callee)) !== useText) {
          return undefined;
        }
        texts.push(context.sourceCode.getText(asNode(only)));
      }
      return texts;
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        wrappers = airlockWrappers(program, names);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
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
          return;
        }
        const judge = judgeOf(call);
        if (judge === undefined || isShadowed(object)) return;
        const local = localOf(property['name']);
        const args = call['arguments'] as readonly NodeRecord[];
        const array = args[0];
        const texts =
          args.length === 1 && array !== undefined && array['type'] === 'ArrayExpression'
            ? useArguments(array, contextAccessOf(judge)?.text)
            : undefined;
        const useText = contextAccessOf(judge)?.text;
        if (local === undefined || texts === undefined || useText === undefined) {
          context.report({ node, messageId: 'promiseCombinator' });
          return;
        }
        const [start, end] = rangeOf(call) as [number, number];
        context.report({
          node,
          messageId: 'promiseCombinator',
          suggest: [
            {
              messageId: 'useCombinator',
              fix: (fixer) =>
                fixer.replaceTextRange([start, end], `${useText}(${local}([${texts.join(', ')}]))`),
            },
          ],
        });
      },
    };
  },
});
