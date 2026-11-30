import type { Context, Fixer, Node, Scope } from '@oxlint/plugins';
import { asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

/** Core combinators whose options must state `concurrency`. */
export const CONCURRENCY_COMBINATORS: ReadonlySet<string> = new Set(['all', 'allSettled']);

/** Text of the two suggested `concurrency` values, in suggestion order. */
export const CONCURRENCY_CHOICES: readonly (readonly [string, string])[] = [
  ['addConcurrencyOne', '1'],
  ['addConcurrencyUnbounded', "'unbounded'"],
];

function keyName(property: NodeRecord): string | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  const name = key['type'] === 'Identifier' ? key['name'] : key['value'];
  return typeof name === 'string' ? name : undefined;
}

/** Reports `all` / `allSettled` without `concurrency`. */
export const explicitConcurrencyRule: YagniRule = defineYagniRule({
  name: 'explicit-concurrency',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description:
        'Require `all` and `allSettled` to state `concurrency` (opt-in style rule, LB-01).',
    },
    messages: {
      missingConcurrency:
        "`all` is called without `concurrency`, so a reader has to know the default. Fix: State it, for example `{ concurrency: 1 }` or `{ concurrency: 'unbounded' }`.",
      addConcurrencyOne: 'Run the ops one after another. Fix: Add `concurrency: 1` to the options.',
      addConcurrencyUnbounded:
        "Start all ops at once, as `Promise.all` does. Fix: Add `concurrency: 'unbounded'` to the options.",
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const isCoreCombinator = (callee: NodeRecord): boolean => {
      const member = coreMemberOf(callee, names, namespaces);
      if (member === undefined || !CONCURRENCY_COMBINATORS.has(member)) return false;
      const root = callee['type'] === 'Identifier' ? callee : callee['object'];
      return isRecord(root) && resolvesToImport(scopeOf(root), String(root['name']));
    };

    /** Builds the edit that states `value`, or undefined when no safe edit exists. */
    const editFor = (
      args: readonly NodeRecord[],
      value: string,
    ): ((fixer: Fixer) => Edit) | undefined => {
      const [first, second] = args;
      if (first === undefined || first['type'] === 'SpreadElement') return undefined;
      if (second === undefined) {
        return (fixer) =>
          fixer.insertTextAfterRange(
            rangeOf(first) as [number, number],
            `, { concurrency: ${value} }`,
          );
      }
      const properties = second['properties'] as readonly NodeRecord[];
      const head = properties[0];
      const [start, end] = rangeOf(second) as [number, number];
      if (head === undefined) {
        return (fixer) => fixer.replaceTextRange([start, end], `{ concurrency: ${value} }`);
      }
      return (fixer) =>
        fixer.insertTextBeforeRange(rangeOf(head) as [number, number], `concurrency: ${value}, `);
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee) || !isCoreCombinator(callee)) return;
        const args = call['arguments'] as readonly NodeRecord[];
        const second = args[1];
        let editable = true;
        if (second !== undefined) {
          if (second['type'] !== 'ObjectExpression') return;
          const properties = second['properties'] as readonly NodeRecord[];
          if (properties.some((property) => keyName(property) === 'concurrency')) return;
          editable = !properties.some((property) => property['type'] === 'SpreadElement');
        }
        const suggest = editable
          ? CONCURRENCY_CHOICES.flatMap(([messageId, value]) => {
              const fix = editFor(args, value);
              return fix === undefined ? [] : [{ messageId, fix }];
            })
          : [];
        context.report({
          node,
          messageId: 'missingConcurrency',
          ...(suggest.length === 0 ? {} : { suggest }),
        });
      },
    };
  },
});
