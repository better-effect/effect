import type { Context, Fix, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, descendantsInOrder, isRecord, nodesOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf, variableNamed } from '../kit/imports.ts';
import { localBindingOf } from '../kit/local-binding.ts';
import { listOf } from '../kit/node-guards.ts';
import { returnedExpressions, someOutsideFunctions } from '../kit/scan.ts';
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

function isBareReturn(node: NodeRecord): boolean {
  return node['type'] === 'ReturnStatement' && !isRecord(node['argument']);
}

function alwaysExits(statement: unknown): boolean {
  if (!isRecord(statement)) return false;
  switch (statement['type']) {
    case 'ReturnStatement':
    case 'ThrowStatement':
      return true;
    case 'BlockStatement':
      return nodesOf(statement['body']).some(alwaysExits);
    case 'IfStatement':
      return alwaysExits(statement['consequent']) && alwaysExits(statement['alternate']);
    default:
      return false;
  }
}

function alwaysReturnsValue(fn: NodeRecord): boolean {
  if (fn['async'] === true || fn['generator'] === true) return false;
  const body = fn['body'];
  if (!isRecord(body)) return false;
  if (body['type'] !== 'BlockStatement') return true;
  return alwaysExits(body) && !someOutsideFunctions(body, isBareReturn);
}

function branchesOf(value: unknown): readonly unknown[] {
  if (!isRecord(value) || value['type'] !== 'ConditionalExpression') return [value];
  return [...branchesOf(value['consequent']), ...branchesOf(value['alternate'])];
}

function isOpFactoryCall(node: NodeRecord, imports: Imports): boolean {
  if (node['type'] !== 'CallExpression') return false;
  const factory = localBindingOf(imports.context, node['callee'])?.value;
  if (factory === undefined || !isFunctionNode(factory) || !alwaysReturnsValue(factory)) {
    return false;
  }
  const returned = returnedExpressions(factory).flatMap(branchesOf);
  return returned.length > 0 && returned.every((value) => isNamedOp(value, imports));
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
  if (!isRecord(wrapped)) return;
  const isOp = isNamedOp(wrapped, imports);
  if (!isOp && !isOpFactoryCall(wrapped, imports)) return;
  const { context } = imports;
  if (!isPureName(name)) {
    context.report({ node: asNode(call), messageId: 'tracedSingleOp' });
    return;
  }
  const source = context.sourceCode.text;
  const [start, end] = rangeOf(call);
  const text = source.slice(...rangeOf(wrapped));
  const unwrap = (fixer: Fixer): Fix =>
    fixer.replaceTextRange([start, end], spaced(text, source, start, end));
  context.report({
    node: asNode(call),
    messageId: 'tracedSingleOp',
    ...(isOp ? { fix: unwrap } : { suggest: [{ messageId: 'tracedSingleOp', fix: unwrap }] }),
  });
}

export const noTracedSingleOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-traced-single-op',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      hasSuggestions: true,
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
