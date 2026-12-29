import type { Context, Fix, Fixer, Node, Variable } from '@oxlint/plugins';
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
import { scopeOf } from '../kit/imports.ts';
import { unwrapped } from '../kit/local-binding.ts';
import { listOf, referenceTo } from '../kit/node-guards.ts';
import { returnedExpressions, someOutsideFunctions } from '../kit/scan.ts';
import { messagesOf } from '../catalogue.ts';

export const SPAN_HELPER = 'withSpan';

const SPAN_PACKAGE = 'opentelemetry';
const WORD_EDGE: RegExp = Object.freeze(/[\p{ID_Continue}$]/u);
const VALUE_DEFINITIONS: ReadonlySet<string> = new Set(['ClassName', 'FunctionName', 'Variable']);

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

function resolvedAt(identifier: NodeRecord, context: Context): Variable | undefined {
  return referenceTo(identifier, scopeOf(context, identifier))?.resolved ?? undefined;
}

function constInit(identifier: NodeRecord, context: Context): unknown {
  const first: unknown = resolvedAt(identifier, context)?.defs[0];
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

function isImplementation(node: unknown): node is NodeRecord {
  if (!isRecord(node) || node['type'] === 'TSDeclareFunction') return false;
  return node['type'] !== 'FunctionDeclaration' || isRecord(node['body']);
}

function valueOfDefinition(node: NodeRecord): NodeRecord | undefined {
  if (node['type'] === 'FunctionDeclaration') return node;
  const declaration = node['parent'];
  const id = node['id'];
  if (node['type'] !== 'VariableDeclarator' || !isRecord(id) || id['type'] !== 'Identifier') {
    return undefined;
  }
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  return unwrapped(node['init']);
}

function factoryOf(callee: unknown, context: Context): NodeRecord | undefined {
  const target = unwrapped(callee);
  if (target?.['type'] !== 'Identifier') return undefined;
  const definitions = (resolvedAt(target, context)?.defs ?? [])
    .filter((definition) => VALUE_DEFINITIONS.has(definition.type))
    .map((definition): unknown => definition.node)
    .filter(isImplementation);
  const [only] = definitions;
  return only === undefined || definitions.length !== 1 ? undefined : valueOfDefinition(only);
}

function isOpFactoryCall(node: NodeRecord, imports: Imports): boolean {
  if (node['type'] !== 'CallExpression') return false;
  const factory = factoryOf(node['callee'], imports.context);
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
    context.report({ node: asNode(call), messageId: 'redundantSpan' });
    return;
  }
  const source = context.sourceCode.text;
  const [start, end] = rangeOf(call);
  const text = source.slice(...rangeOf(wrapped));
  const unwrap = (fixer: Fixer): Fix =>
    fixer.replaceTextRange([start, end], spaced(text, source, start, end));
  context.report({
    node: asNode(call),
    messageId: 'redundantSpan',
    ...(isOp ? { fix: unwrap } : { suggest: [{ messageId: 'redundantSpan', fix: unwrap }] }),
  });
}

export const noRedundantSpanRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-redundant-span',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Report the span helper around one named op, which already has a span.',
      },
      messages: messagesOf('no-redundant-span'),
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
