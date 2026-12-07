import { eslintCompatPlugin } from '@oxlint/plugins';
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
import { storedFactoriesOf } from './no-result-in-factory/stored-factory.ts';

interface Judged {
  readonly result: boolean;
  readonly stored: boolean;
}

function noResultInFactory(): YagniRule {
  const rule = defineYagniRule({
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
        const messageIdOf = (expression: NodeRecord, found: Judged): string | undefined => {
          if (found.result && isResult(expression)) return 'resultInFactory';
          return found.stored && isOpForm(expression, forms) ? 'opInFactory' : undefined;
        };
        const checkFactory = (factory: NodeRecord, found: Judged): void => {
          for (const expression of returnedExpressions(factory)) {
            const messageId = messageIdOf(expression, found);
            if (messageId !== undefined) context.report({ node: asNode(expression), messageId });
          }
        };
        const checkCall = (node: NodeRecord): void => {
          const callee = node['callee'];
          if (node['type'] !== 'CallExpression' || !isWire(callee)) return;
          const written = factoriesOfWireCall(node, isWire);
          const bound = isRecord(callee) && isImportedCallee(context, callee);
          for (const factory of storedFactoriesOf(node)) {
            checkFactory(factory, { result: written.includes(factory), stored: bound });
          }
        };
        const walk = (node: NodeRecord): void => {
          checkCall(node);
          for (const child of childNodes(node)) walk(child);
        };
        walk(asRecord(program));
      },
    }),
  });
  eslintCompatPlugin({
    meta: { name: 'no-result-in-factory' },
    rules: { 'no-result-in-factory': rule },
  });
  return rule;
}

export const noResultInFactoryRule: YagniRule = Object.freeze(noResultInFactory());
