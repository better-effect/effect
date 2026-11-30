import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { hasOpaqueKey, hasSpread, objectProperty, optionsArgument } from '../kit/options.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a `retry` call that sets no `retryOnError` filter . */
export const noUnfilteredRetryRule: YagniRule = defineYagniRule({
  name: 'no-unfiltered-retry',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a retry that does not filter failures with retryOnError.' },
    messages: {
      unfilteredRetry:
        '`retry` without `retryOnError` retries permanent failures such as `NotFound`. Fix: Add `retryOnError` with the names of the transient errors',
    },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const names = betterEffectNames(program);
      const namespaces = betterEffectNamespaces(program);
      const isImported = (callee: NodeRecord): boolean => isImportedCallee(context, callee);
      const unfiltered = (call: NodeRecord): boolean => {
        const options = optionsArgument(call, 1);
        if (options === 'opaque') return false;
        if (options === 'missing') return true;
        return (
          !hasSpread(options) &&
          !hasOpaqueKey(options) &&
          objectProperty(options, 'retryOnError') === undefined
        );
      };
      const walk = (node: NodeRecord): void => {
        if (node['type'] === 'CallExpression') {
          const callee = node['callee'];
          const found = beCallee(callee, names, namespaces);
          if (
            found?.name === 'retry' &&
            isRecord(callee) &&
            isImported(callee) &&
            unfiltered(node)
          ) {
            context.report({ node: asNode(node), messageId: 'unfilteredRetry' });
          }
        }
        for (const child of childNodes(node)) walk(child);
      };
      walk(asRecord(program));
    },
  }),
});
