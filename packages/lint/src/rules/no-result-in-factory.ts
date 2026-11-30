import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  factoriesOfWireCall,
  isResultShapedObject,
  returnedExpressions,
} from './no-result-in-factory/factories.ts';

/** Reports a `wire` factory that returns `ok(...)`, `err(...)` or an object literal in the `Result` shape (`kind`). */
export const noResultInFactoryRule: YagniRule = defineYagniRule({
  name: 'no-result-in-factory',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report a wire factory that returns a Result instead of the dependency.' },
    messages: {
      resultInFactory:
        'A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself. Fix: Return the value, or raise a typed failure through the factory context `fail`',
    },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const names = betterEffectNames(program);
      const namespaces = betterEffectNamespaces(program);
      const isWire = (callee: unknown): boolean => {
        const found = beCallee(callee, names, namespaces);
        return found?.pkg === 'wire' && found.name === 'wire';
      };
      const isResultCall = (node: NodeRecord): boolean => {
        if (node['type'] !== 'CallExpression') return false;
        const found = beCallee(node['callee'], names, namespaces);
        return found?.pkg === 'core' && (found.name === 'ok' || found.name === 'err');
      };
      const walk = (node: NodeRecord): void => {
        for (const factory of factoriesOfWireCall(node, isWire)) {
          for (const expression of returnedExpressions(factory, isFunctionNode)) {
            if (isResultCall(expression) || isResultShapedObject(expression)) {
              context.report({ node: asNode(expression), messageId: 'resultInFactory' });
            }
          }
        }
        for (const child of childNodes(node)) walk(child);
      };
      walk(asRecord(program));
    },
  }),
});
