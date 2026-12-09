import { isArray } from '@better-effect/kernel/guards';
import type { Node, Scope } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  childNodes,
  firstOf,
  isRecord,
  rangeOf,
  stringTextOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import { objectProperty } from '../kit/options.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Whether an unbounded `concurrency` option is checked too; off by default. */
export const DEFAULT_FLAG_CONCURRENCY = false;

/** Options of `no-unbounded-capacity`. */
export interface NoUnboundedCapacityOptions {
  /** Also report an unbounded `concurrency` option of a better-effect call. */
  readonly flagConcurrency?: boolean;
}

/** Reports an `Infinity` capacity on a channel, topic or semaphore . */
export const noUnboundedCapacityRule: YagniRule = defineYagniRule({
  name: 'no-unbounded-capacity',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { flagConcurrency: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report an Infinity capacity on a channel, topic or semaphore.' },
    messages: {
      unboundedCapacity:
        '`Infinity` capacity on a channel, topic or semaphore hides a memory risk. Fix: Write a number, or justify `Infinity` in a comment',
    },
  },
  defaultOptions: [{ flagConcurrency: DEFAULT_FLAG_CONCURRENCY }],
  createOnce: (context) => {
    let flagConcurrency = DEFAULT_FLAG_CONCURRENCY;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoUnboundedCapacityOptions]>(context, [
          { flagConcurrency: DEFAULT_FLAG_CONCURRENCY },
        ]);
        flagConcurrency = options.flagConcurrency ?? DEFAULT_FLAG_CONCURRENCY;
      },
      Program(program: Node): void {
        const names = betterEffectNames(program);
        const namespaces = betterEffectNamespaces(program);
        const sourceCode = context.sourceCode;
        const commentLines = new Set<number>();
        for (const comment of sourceCode.getAllComments()) {
          const loc = sourceCode.getLocFromIndex(rangeOf(comment as unknown as NodeRecord)[0]);
          const end = sourceCode.getLocFromIndex(rangeOf(comment as unknown as NodeRecord)[1]);
          for (let line = loc.line; line <= end.line; line += 1) commentLines.add(line);
        }
        const isUnshadowedGlobal = (node: NodeRecord, name: string): boolean => {
          let scope: Scope | null = sourceCode.getScope(
            asNode(node) as Parameters<typeof sourceCode.getScope>[0],
          );
          while (scope !== null) {
            const variable = scope.set.get(name);
            if (variable !== undefined && variable.defs.length > 0) return false;
            scope = scope.upper;
          }
          return true;
        };
        const isPositiveInfinity = (node: NodeRecord): boolean => {
          const object = node['object'];
          const property = node['property'];
          return (
            node['computed'] !== true &&
            isRecord(object) &&
            object['name'] === 'Number' &&
            isRecord(property) &&
            property['name'] === 'POSITIVE_INFINITY' &&
            isUnshadowedGlobal(node, 'Number')
          );
        };
        const isInfinite = (node: unknown, allowText: boolean): node is NodeRecord => {
          if (!isRecord(node)) return false;
          if (node['type'] === 'Identifier') {
            return node['name'] === 'Infinity' && isUnshadowedGlobal(node, 'Infinity');
          }
          if (node['type'] === 'MemberExpression') return isPositiveInfinity(node);
          return allowText && stringTextOf(node) === 'unbounded';
        };
        const justified = (node: NodeRecord): boolean => {
          const line = sourceCode.getLocFromIndex(rangeOf(node)[0]).line;
          return commentLines.has(line) || commentLines.has(line - 1);
        };
        const flag = (value: unknown, allowText: boolean): void => {
          if (isInfinite(value, allowText) && !justified(value)) {
            context.report({ node: asNode(value), messageId: 'unboundedCapacity' });
          }
        };
        const valueOf = (object: unknown, key: string): unknown => {
          if (!isRecord(object) || object['type'] !== 'ObjectExpression') return undefined;
          const property = objectProperty(object, key);
          return property?.['value'];
        };
        const flagCall = (call: NodeRecord): void => {
          const found = beCallee(call['callee'], names, namespaces);
          if (found === undefined) return;
          const args = call['arguments'];
          const first = firstOf(args);
          if (found.name === 'semaphore') flag(first, false);
          else if (found.name === 'channel' || found.name === 'topic') {
            flag(valueOf(first, 'capacity'), false);
          }
          if (flagConcurrency && isArray(args)) {
            for (const arg of args) flag(valueOf(arg, 'concurrency'), true);
          }
        };
        const walk = (node: NodeRecord): void => {
          if (node['type'] === 'CallExpression') flagCall(node);
          for (const child of childNodes(node)) walk(child);
        };
        walk(asRecord(program));
      },
    };
  },
});
