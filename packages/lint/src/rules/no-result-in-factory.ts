import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, childNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { returnedExpressions } from '../kit/scan.ts';
import { factoriesOfWireCall, isResultShapedObject } from './no-result-in-factory/factories.ts';
import { isOpForm } from './no-result-in-factory/op-forms.ts';
import type { OpFormContext } from './no-result-in-factory/op-forms.ts';
import { isStoredFactory } from './no-result-in-factory/stored-factory.ts';

export const noResultInFactoryRule: YagniRule = defineYagniRule({
  name: 'no-result-in-factory',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a wire factory that returns a Result or an op instead of the dependency.',
    },
    messages: messagesOf('no-result-in-factory'),
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const names = betterEffectNames(program);
      const namespaces = betterEffectNamespaces(program);
      const forms: OpFormContext = { context, names, namespaces };
      const isWire = (callee: unknown): boolean => {
        const found = beCallee(callee, names, namespaces);
        return found?.pkg === 'wire' && found.name === 'wire';
      };
      const isResult = (node: NodeRecord): boolean => {
        if (node['type'] !== 'CallExpression') return isResultShapedObject(node);
        const found = beCallee(node['callee'], names, namespaces);
        return found?.pkg === 'core' && (found.name === 'ok' || found.name === 'err');
      };
      const messageIdOf = (expression: NodeRecord, stored: boolean): string | undefined => {
        if (isResult(expression)) return 'resultInFactory';
        return stored && isOpForm(expression, forms) ? 'opInFactory' : undefined;
      };
      const checkFactory = (factory: NodeRecord, bound: boolean): void => {
        const stored = bound && isStoredFactory(factory);
        for (const expression of returnedExpressions(factory)) {
          const messageId = messageIdOf(expression, stored);
          if (messageId !== undefined) context.report({ node: asNode(expression), messageId });
        }
      };
      const walk = (node: NodeRecord): void => {
        const callee = node['callee'];
        for (const factory of factoriesOfWireCall(node, isWire)) {
          checkFactory(factory, isRecord(callee) && isImportedCallee(context, callee));
        }
        for (const child of childNodes(node)) walk(child);
      };
      walk(asRecord(program));
    },
  }),
});
