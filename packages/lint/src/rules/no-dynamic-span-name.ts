import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { beCallee, betterEffectNames, betterEffectNamespaces } from '../kit/be-imports.ts';
import type { BeName } from '../kit/be-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** True for a string literal, a substitution-free template literal, or a `+` of such constants. */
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

/** True when the name expression is built at run time by syntax: a substituting template, a `+` with a non-constant operand, or a call. */
function isDynamicName(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'TemplateLiteral') return !isConstantText(node);
  if (node['type'] === 'BinaryExpression') return node['operator'] === '+' && !isConstantText(node);
  return node['type'] === 'CallExpression';
}

function isExport(
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  pkgs: readonly string[],
  name: string,
): boolean {
  const found = beCallee(callee, names, namespaces);
  return found !== undefined && found.name === name && pkgs.includes(found.pkg);
}

/** Reports a span or op name that is built at run time instead of being a literal. */
export const noDynamicSpanNameRule: YagniRule = defineYagniRule({
  name: 'no-dynamic-span-name',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a span name that is built from a run-time value.' },
    messages: {
      dynamicSpanName:
        'A span name is built at run time, so cardinality explodes in the tracing backend. Fix: use a literal name and put ids in `attributes`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: ReadonlyMap<string, BeName> = new Map();
    let namespaces: ReadonlyMap<string, string> = new Map();

    const firstArgument = (call: NodeRecord): NodeRecord | undefined => {
      const args = call['arguments'];
      const first: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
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
        if (isExport(callee, names, namespaces, ['otel', 'core'], 'traced')) {
          judged = call;
        } else if (isRecord(callee) && callee['type'] === 'CallExpression') {
          if (isExport(callee['callee'], names, namespaces, ['core'], 'op')) judged = callee;
        }
        const name = judged === undefined ? undefined : firstArgument(judged);
        if (name !== undefined && isDynamicName(name)) {
          context.report({ node: asNode(name), messageId: 'dynamicSpanName' });
        }
      },
    };
  },
});
