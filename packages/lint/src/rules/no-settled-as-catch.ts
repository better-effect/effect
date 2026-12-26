import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, entityPath, identifierName, isRecord, nodesOf, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { floatingOwnedCall } from '../kit/core-callee.ts';
import { coreNames, isFunctionNode } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { importedNames, resolvesToImport } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { unwrapped as withoutTypes } from '../kit/local-binding.ts';
import { listOf, scopeAt } from '../kit/node-guards.ts';
import { globalRoots, memberOn, unwrapped } from '../kit/platform-globals.ts';
import type { GlobalRoot } from '../kit/platform-globals.ts';
import { messagesOf } from '../catalogue.ts';
import { isLocallyBound, judgingFunction, reportedCombinator } from './no-promise-all-in-op.ts';

const PROMISE = 'Promise';
const WATCHED: ReadonlySet<string> = new Set([PROMISE]);
const NODE_SCHEME = 'node:';
const SYNC_SUFFIX = 'Sync';
const OWNED_MESSAGES: ReadonlyMap<string, string> = new Map([
  ['run', 'settledRun'],
  ['use', 'settledUse'],
]);

interface Reading {
  readonly sourceCode: SourceCode;
  readonly names: CoreNames;
  readonly imports: ReadonlyMap<string, ImportedName>;
}

function settledCall({ node }: GlobalRoot): NodeRecord | undefined {
  const member = memberOn(node);
  if (member === undefined || keyName(member) !== 'allSettled') return undefined;
  const callee = unwrapped(member);
  const call = parentOf(callee);
  return call?.['type'] === 'CallExpression' && call['callee'] === callee ? call : undefined;
}

function onlyItemOf(call: NodeRecord): NodeRecord | undefined {
  const list = withoutTypes(listOf(call['arguments'])[0]);
  const items = list?.['type'] === 'ArrayExpression' ? listOf(list['elements']) : [];
  const item = items.length === 1 ? withoutTypes(items[0]) : undefined;
  return item?.['type'] === 'SpreadElement' ? undefined : item;
}

function onlyExpressionOf(executor: NodeRecord): NodeRecord | undefined {
  const body = executor['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return withoutTypes(body);
  const [statement, ...others] = nodesOf(body['body']);
  return others.length === 0 && statement?.['type'] === 'ExpressionStatement'
    ? withoutTypes(statement['expression'])
    : undefined;
}

function executorOf(item: NodeRecord, sourceCode: SourceCode): NodeRecord | undefined {
  const callee = item['callee'];
  if (item['type'] !== 'NewExpression' || !isRecord(callee)) return undefined;
  if (identifierName(callee) !== PROMISE || isLocallyBound(sourceCode, callee)) return undefined;
  const [executor] = nodesOf(item['arguments']);
  if (executor === undefined || !isFunctionNode(executor)) return undefined;
  return executor['async'] === true || executor['generator'] === true ? undefined : executor;
}

function resolvedValueOf(executor: NodeRecord): NodeRecord | undefined {
  const resolve = identifierName(nodesOf(executor['params'])[0]);
  const called = onlyExpressionOf(executor);
  if (resolve === undefined || called?.['type'] !== 'CallExpression') return undefined;
  const [value, ...others] = nodesOf(called['arguments']);
  return identifierName(called['callee']) === resolve && others.length === 0
    ? withoutTypes(value)
    : undefined;
}

function hasOnePlainArgument(call: NodeRecord): boolean {
  const [argument, ...others] = nodesOf(call['arguments']);
  return others.length === 0 && argument !== undefined && argument['type'] !== 'SpreadElement';
}

function isJSONCall(call: NodeRecord, sourceCode: SourceCode): boolean {
  const callee = call['callee'];
  const object = isRecord(callee) ? callee['object'] : undefined;
  if (!isRecord(object) || isLocallyBound(sourceCode, object)) return false;
  const path = entityPath(callee);
  return path === 'JSON.stringify' || (path === 'JSON.parse' && hasOnePlainArgument(call));
}

function isNodeSyncCall(call: NodeRecord, { sourceCode, imports }: Reading): boolean {
  const callee = call['callee'];
  const name = identifierName(callee);
  const entry = name === undefined ? undefined : imports.get(name);
  if (name === undefined || entry === undefined) return false;
  return (
    entry.source.startsWith(NODE_SCHEME) &&
    entry.imported.endsWith(SYNC_SUFFIX) &&
    resolvesToImport(scopeAt(sourceCode, callee), name)
  );
}

function wrapsSyncCall(item: NodeRecord, reading: Reading): boolean {
  const executor = executorOf(item, reading.sourceCode);
  const value = executor === undefined ? undefined : resolvedValueOf(executor);
  if (value?.['type'] !== 'CallExpression') return false;
  return isJSONCall(value, reading.sourceCode) || isNodeSyncCall(value, reading);
}

function ownedMessageOf(item: NodeRecord, { sourceCode, names }: Reading): string | undefined {
  if (item['type'] !== 'CallExpression') return undefined;
  const owner = floatingOwnedCall(sourceCode, item, names);
  return owner === undefined ? undefined : OWNED_MESSAGES.get(owner);
}

function messageIdOf(call: NodeRecord, item: NodeRecord, reading: Reading): string {
  const owned = ownedMessageOf(item, reading);
  if (owned !== undefined) return owned;
  const place = judgingFunction(reading.sourceCode, call, reading.names)?.kind;
  if (place === 'airlock') return 'settledInAirlock';
  if (wrapsSyncCall(item, reading)) return 'settledSyncCall';
  return place === 'op' ? 'settledCallInOp' : 'settledAsCatch';
}

export const noSettledAsCatchRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-settled-as-catch',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report `Promise.allSettled` with one item, used as a `catch`.' },
      messages: messagesOf('no-settled-as-catch'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(program: Node): void {
        const { sourceCode } = context;
        const { globalScope } = sourceCode.scopeManager;
        if (globalScope === null) return;
        const reading: Reading = {
          sourceCode,
          names: coreNames(program),
          imports: importedNames(program),
        };
        for (const root of globalRoots(globalScope, WATCHED)) {
          const call = settledCall(root);
          const item = call === undefined ? undefined : onlyItemOf(call);
          if (call === undefined || item === undefined) continue;
          if (reportedCombinator(sourceCode, call, reading.names) !== undefined) continue;
          context.report({ node: asNode(call), messageId: messageIdOf(call, item, reading) });
        }
      },
    }),
  }),
);
