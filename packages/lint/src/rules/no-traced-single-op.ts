import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, descendantsInOrder, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf, variableNamed } from '../kit/imports.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const SPAN_HELPER = 'withSpan';

const SPAN_PACKAGE = 'opentelemetry';
const WORD_EDGE: RegExp = Object.freeze(/[\p{ID_Continue}$]/u);

interface Imports {
  readonly context: Context;
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

function isImportOf(imports: Imports, callee: unknown, pkg: string, exportName: string): boolean {
  const found = visibleBeCallee(imports.context, callee, imports.names, imports.namespaces);
  return found?.pkg === pkg && found.name === exportName;
}

function isNamedOpBuild(node: unknown, imports: Imports): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const factory = node['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return false;
  if (listOf(factory['arguments']).length === 0) return false;
  return isImportOf(imports, factory['callee'], 'core', 'op');
}

function constInit(identifier: NodeRecord, context: Context): unknown {
  const binding = variableNamed(scopeOf(context, identifier), String(identifier['name']));
  const first: unknown = binding?.defs[0];
  if (!isRecord(first) || first['type'] !== 'Variable') return undefined;
  const declarator = first['node'];
  const isConst = isRecord(first['parent']) && first['parent']['kind'] === 'const';
  return isConst && isRecord(declarator) ? declarator['init'] : undefined;
}

function isNamedOp(node: unknown, imports: Imports): boolean {
  if (isRecord(node) && node['type'] === 'Identifier') {
    return isNamedOpBuild(constInit(node, imports.context), imports);
  }
  return isNamedOpBuild(node, imports);
}

function isPlainValue(node: unknown): boolean {
  return isRecord(node) && (node['type'] === 'Literal' || node['type'] === 'Identifier');
}

function isPureName(node: unknown): boolean {
  if (isPlainValue(node)) return true;
  if (!isRecord(node) || node['type'] !== 'TemplateLiteral') return false;
  return listOf(node['expressions']).every(isPlainValue);
}

function spaced(text: string, source: string, start: number, end: number): string {
  const head = WORD_EDGE.test(source.charAt(start - 1)) && WORD_EDGE.test(text.charAt(0));
  const tail = WORD_EDGE.test(source.charAt(end)) && WORD_EDGE.test(text.at(-1) ?? '');
  return `${head ? ' ' : ''}${text}${tail ? ' ' : ''}`;
}

function checkCall(call: NodeRecord, imports: Imports): void {
  const args = listOf(call['arguments']);
  if (args.length !== 2 || !isImportOf(imports, call['callee'], SPAN_PACKAGE, SPAN_HELPER)) return;
  const name: unknown = args[0];
  const wrapped: unknown = args[1];
  if (!isRecord(wrapped) || !isNamedOp(wrapped, imports)) return;
  const { context } = imports;
  if (!isPureName(name)) {
    context.report({ node: asNode(call), messageId: 'tracedSingleOp' });
    return;
  }
  const source = context.sourceCode.text;
  const [start, end] = rangeOf(call);
  const text = source.slice(...rangeOf(wrapped));
  context.report({
    node: asNode(call),
    messageId: 'tracedSingleOp',
    fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], spaced(text, source, start, end)),
  });
}

export const noTracedSingleOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-traced-single-op',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Report the span helper around one named op, which already has a span.',
      },
      messages: messagesOf('no-traced-single-op'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(program: Node): void {
        const imports: Imports = {
          context,
          names: betterEffectNames(program),
          namespaces: betterEffectNamespaces(program),
        };
        for (const found of descendantsInOrder(asRecord(program))) {
          if (found['type'] === 'CallExpression') checkCall(found, imports);
        }
      },
    }),
  }),
);
