import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { listOf } from '../kit/node-guards.ts';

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

type ExportMatcher = (callee: unknown, pkgs: readonly string[], name: string) => boolean;

function exportMatcher(
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): ExportMatcher {
  return (callee, pkgs, name) => {
    const found = beCallee(callee, names, namespaces);
    return found?.name === name && pkgs.includes(found.pkg);
  };
}

export const noDynamicSpanNameRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-dynamic-span-name',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a span name that is built from a run-time value.' },
    },
    createOnce: (context) => {
      let isExport: ExportMatcher = () => false;

      const firstArgument = (call: NodeRecord): NodeRecord | undefined => {
        const args = call['arguments'];
        const first: unknown = listOf(args)[0];
        return isRecord(first) ? first : undefined;
      };

      return {
        Program(program: Node): void {
          isExport = exportMatcher(betterEffectNames(program), betterEffectNamespaces(program));
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const callee = call['callee'];
          let judged: NodeRecord | undefined;
          if (isExport(callee, ['otel', 'core'], 'traced')) {
            judged = call;
          } else if (isRecord(callee) && callee['type'] === 'CallExpression') {
            if (isExport(callee['callee'], ['core'], 'op')) judged = callee;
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
