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
import { hasSpread, objectProperty, optionsArgument } from '../kit/options.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const properties = (object: NodeRecord): readonly NodeRecord[] => {
  const list = object['properties'];
  return Array.isArray(list) ? (list as readonly unknown[]).filter(isRecord) : [];
};

const bracketedLiteral = (property: NodeRecord): unknown => {
  const key = property['key'];
  return isRecord(key) && key['type'] === 'Literal' ? key['value'] : undefined;
};

/** A bracketed key that is not a string literal may name anything, so the options are opaque. */
const hasUnreadableKey = (object: NodeRecord): boolean =>
  properties(object).some(
    (property) => property['computed'] === true && typeof bracketedLiteral(property) !== 'string',
  );

/** A bracketed string-literal key `['retryOnError']` counts like the plain key. */
const hasBracketedFilter = (object: NodeRecord): boolean =>
  properties(object).some(
    (property) => property['computed'] === true && bracketedLiteral(property) === 'retryOnError',
  );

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
          !hasUnreadableKey(options) &&
          objectProperty(options, 'retryOnError') === undefined &&
          !hasBracketedFilter(options)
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
