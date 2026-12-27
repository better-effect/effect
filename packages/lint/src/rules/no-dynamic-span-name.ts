import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

function isConstantText(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'Literal') return typeof node['value'] === 'string';
  if (node['type'] === 'TemplateLiteral') {
    return !Array.isArray(node['expressions']) || node['expressions'].length === 0;
  }
  return (
    node['type'] === 'BinaryExpression' &&
    node['operator'] === '+' &&
    isConstantText(node['left']) &&
    isConstantText(node['right'])
  );
}

function isDynamicName(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'TemplateLiteral') return !isConstantText(node);
  if (node['type'] === 'BinaryExpression') return node['operator'] === '+' && !isConstantText(node);
  return node['type'] === 'CallExpression';
}

function isExport(
  context: Context,
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  pkgs: readonly string[],
  name: string,
): boolean {
  const found = visibleBeCallee(context, callee, names, namespaces);
  return found?.name === name && pkgs.includes(found.pkg);
}

export const noDynamicSpanNameRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-dynamic-span-name',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a span name that is built from a run-time value.' },
      messages: messagesOf('no-dynamic-span-name'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: ReadonlyMap<string, BeName> = new Map();
      let namespaces: ReadonlyMap<string, string> = new Map();

      const firstArgument = (call: NodeRecord): NodeRecord | undefined => {
        const args = call['arguments'];
        const first: unknown = listOf(args)[0];
        return isRecord(first) ? first : undefined;
      };

      return {
        before(): void {
          names = new Map();
          namespaces = new Map();
        },
        Program(program: Node): void {
          names = betterEffectNames(program);
          namespaces = betterEffectNamespaces(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const callee = call['callee'];
          let judged: NodeRecord | undefined;
          if (isExport(context, callee, names, namespaces, ['opentelemetry'], 'withSpan')) {
            judged = call;
          } else if (isRecord(callee) && callee['type'] === 'CallExpression') {
            if (isExport(context, callee['callee'], names, namespaces, ['core'], 'op')) {
              judged = callee;
            }
          }
          const name = judged === undefined ? undefined : firstArgument(judged);
          if (name !== undefined && isDynamicName(name)) {
            context.report({ node: asNode(name), messageId: 'dynamicSpanName' });
          }
        },
      };
    },
  }),
);
