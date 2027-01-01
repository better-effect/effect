import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, parentOf, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { replacesMember, writtenApartFromDeclaration } from '../kit/core-callee.ts';
import { contextAccessOf, coreNames, coreNamespaces, isFunctionNode } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { importedNames, resolvesToImport } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { unwrapped as withoutTypes } from '../kit/local-binding.ts';
import { declaredVariablesAt, listOf, scopeAt, visibleVariable } from '../kit/node-guards.ts';
import {
  GLOBAL_HOLDERS,
  globalRoots,
  memberOn,
  unwrapped,
  withConstAliases,
} from '../kit/platform-globals.ts';
import type { GlobalRoot } from '../kit/platform-globals.ts';
import { messagesOf } from '../catalogue.ts';
import { isLocallyBound, judgingFunction, reportedCombinator } from './no-promise-all-in-op.ts';
import type { JudgingKindOf } from './no-promise-all-in-op.ts';

const PROMISE = 'Promise';
const WATCHED: ReadonlySet<string> = new Set([PROMISE, ...GLOBAL_HOLDERS]);
const NODE_SCHEME = 'node:';
const SYNC_SUFFIX = 'Sync';

interface Reading {
  readonly sourceCode: SourceCode;
  readonly names: CoreNames;
  readonly namespaces: ReadonlySet<string>;
  readonly imports: ReadonlyMap<string, ImportedName>;
}

function peeled(node: unknown): NodeRecord | undefined {
  let current = withoutTypes(node);
  while (current?.['type'] === 'ChainExpression') current = withoutTypes(current['expression']);
  return current;
}

function staticKey(member: NodeRecord): string | undefined {
  return member['computed'] === true
    ? stringTextOf(withoutTypes(member['property']))
    : keyName(member);
}

function promiseReferences(root: GlobalRoot, sourceCode: SourceCode): readonly NodeRecord[] {
  if (root.global === PROMISE) return withConstAliases(sourceCode, root.node);
  return withConstAliases(sourceCode, root.node).flatMap((holder) => {
    const member = memberOn(holder);
    return member !== undefined && staticKey(member) === PROMISE
      ? withConstAliases(sourceCode, member)
      : [];
  });
}

function instantiated(member: NodeRecord): NodeRecord {
  let current = unwrapped(member);
  let parent = parentOf(current);
  while (parent?.['type'] === 'TSInstantiationExpression') {
    current = unwrapped(parent);
    parent = parentOf(current);
  }
  return current;
}

function settledCall(promise: NodeRecord): NodeRecord | undefined {
  const member = memberOn(promise);
  if (member === undefined || staticKey(member) !== 'allSettled') return undefined;
  const callee = instantiated(member);
  const call = parentOf(callee);
  return call?.['type'] === 'CallExpression' && call['callee'] === callee ? call : undefined;
}

function onlyItemOf(call: NodeRecord): NodeRecord | undefined {
  const list = withoutTypes(listOf(call['arguments'])[0]);
  const items = list?.['type'] === 'ArrayExpression' ? listOf(list['elements']) : [];
  const item = items.length === 1 ? withoutTypes(items[0]) : undefined;
  return item?.['type'] === 'SpreadElement' ? undefined : item;
}

function globalPathOf(node: unknown, sourceCode: SourceCode): string | undefined {
  const target = peeled(node);
  if (target?.['type'] === 'Identifier') {
    return isLocallyBound(sourceCode, target) ? undefined : String(target['name']);
  }
  if (target?.['type'] !== 'MemberExpression') return undefined;
  const object = globalPathOf(target['object'], sourceCode);
  const key = staticKey(target);
  if (object === undefined || key === undefined) return undefined;
  return GLOBAL_HOLDERS.has(object) ? key : `${object}.${key}`;
}

function onlyExpressionOf(executor: NodeRecord): NodeRecord | undefined {
  const body = executor['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return peeled(body);
  const [statement, ...others] = nodesOf(body['body']);
  return others.length === 0 && statement?.['type'] === 'ExpressionStatement'
    ? peeled(statement['expression'])
    : undefined;
}

function executorOf(item: NodeRecord, sourceCode: SourceCode): NodeRecord | undefined {
  if (item['type'] !== 'NewExpression') return undefined;
  if (globalPathOf(item['callee'], sourceCode) !== PROMISE) return undefined;
  const executor = peeled(nodesOf(item['arguments'])[0]);
  if (executor === undefined || !isFunctionNode(executor)) return undefined;
  if (executor['async'] === true || executor['generator'] === true) return undefined;
  return nodesOf(executor['params']).every((param) => param['type'] === 'Identifier')
    ? executor
    : undefined;
}

function resolvesOnce(executor: NodeRecord, sourceCode: SourceCode): boolean {
  const variables = declaredVariablesAt(sourceCode, executor);
  return variables.flatMap((variable) => variable.references).length === 1;
}

function resolvedValueOf(executor: NodeRecord, sourceCode: SourceCode): NodeRecord | undefined {
  const resolve = nodesOf(executor['params'])[0]?.['name'];
  const called = onlyExpressionOf(executor);
  if (resolve === undefined || called?.['type'] !== 'CallExpression') return undefined;
  const callee = peeled(called['callee']);
  const [value, ...others] = nodesOf(called['arguments']);
  if (callee?.['type'] !== 'Identifier' || callee['name'] !== resolve) return undefined;
  return others.length === 0 && resolvesOnce(executor, sourceCode) ? peeled(value) : undefined;
}

function hasOnePlainArgument(call: NodeRecord): boolean {
  const [argument, ...others] = nodesOf(call['arguments']);
  return others.length === 0 && argument !== undefined && argument['type'] !== 'SpreadElement';
}

function isJSONCall(call: NodeRecord, sourceCode: SourceCode): boolean {
  const path = globalPathOf(call['callee'], sourceCode);
  return path === 'JSON.stringify' || (path === 'JSON.parse' && hasOnePlainArgument(call));
}

function isNodeSyncCall(call: NodeRecord, { sourceCode, imports }: Reading): boolean {
  const callee = peeled(call['callee']);
  if (callee?.['type'] !== 'Identifier') return false;
  const name = String(callee['name']);
  const entry = imports.get(name);
  if (entry === undefined) return false;
  return (
    entry.source.startsWith(NODE_SCHEME) &&
    entry.imported.endsWith(SYNC_SUFFIX) &&
    resolvesToImport(scopeAt(sourceCode, callee), name)
  );
}

function wrapsSyncCall(item: NodeRecord, reading: Reading): boolean {
  const executor = executorOf(item, reading.sourceCode);
  const value = executor === undefined ? undefined : resolvedValueOf(executor, reading.sourceCode);
  if (value?.['type'] !== 'CallExpression') return false;
  return isJSONCall(value, reading.sourceCode) || isNodeSyncCall(value, reading);
}

function importNameOf(node: unknown, sourceCode: SourceCode): string | undefined {
  const root = peeled(node);
  if (root?.['type'] !== 'Identifier') return undefined;
  const name = String(root['name']);
  return resolvesToImport(scopeAt(sourceCode, root), name) ? name : undefined;
}

function coreMemberAt(node: unknown, reading: Reading): string | undefined {
  const target = peeled(node);
  if (target === undefined) return undefined;
  const isMember = target['type'] === 'MemberExpression';
  const name = importNameOf(isMember ? target['object'] : target, reading.sourceCode);
  if (name === undefined) return undefined;
  if (!isMember) return reading.names.get(name);
  return reading.namespaces.has(name) ? staticKey(target) : undefined;
}

function constantValueOf(identifier: NodeRecord, sourceCode: SourceCode): NodeRecord | undefined {
  const name = String(identifier['name']);
  const definition = visibleVariable(scopeAt(sourceCode, identifier), name)?.defs[0];
  if (definition?.type !== 'Variable' || !isRecord(definition.node)) return undefined;
  if (!isRecord(definition.parent) || definition.parent.kind !== 'const') return undefined;
  return peeled(definition.node.init);
}

function builderOf(callee: unknown, reading: Reading): 'airlock' | 'op' | undefined {
  const target = peeled(callee);
  const factory =
    target?.['type'] === 'Identifier' ? constantValueOf(target, reading.sourceCode) : target;
  if (factory?.['type'] !== 'CallExpression') return undefined;
  const member = coreMemberAt(factory['callee'], reading);
  if (member === 'airlock') return member;
  return member === 'op' && target?.['type'] === 'CallExpression' ? member : undefined;
}

function argumentOf(fn: NodeRecord): NodeRecord {
  let current = fn;
  let parent = parentOf(current);
  while (parent !== undefined && withoutTypes(parent) === fn) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

function visibleKindOf(reading: Reading): JudgingKindOf {
  return (fn) => {
    const argument = argumentOf(fn);
    const call = parentOf(argument);
    if (call?.['type'] !== 'CallExpression') return undefined;
    return listOf(call['arguments'])[0] === argument
      ? builderOf(call['callee'], reading)
      : undefined;
  };
}

function contextRootOf(callee: NodeRecord, access: OpContextAccess): NodeRecord | undefined {
  const isMember = access.kind === 'member';
  if (isMember && (callee['type'] !== 'MemberExpression' || staticKey(callee) !== 'use')) {
    return undefined;
  }
  const root = isMember ? peeled(callee['object']) : callee;
  return root?.['type'] === 'Identifier' && root['name'] === access.name ? root : undefined;
}

function isStableContext(
  root: NodeRecord,
  body: NodeRecord,
  access: OpContextAccess,
  sourceCode: SourceCode,
): boolean {
  const variable = visibleVariable(scopeAt(sourceCode, root), access.name);
  const definition = variable?.defs[0];
  if (variable === undefined || definition?.type !== 'Parameter') return false;
  if (!isRecord(definition.node) || rangeOf(definition.node)[0] !== rangeOf(body)[0]) return false;
  if (writtenApartFromDeclaration(variable)) return false;
  return access.kind !== 'member' || !replacesMember(variable, 'use');
}

function callsUse(call: NodeRecord, reading: Reading): boolean {
  const kindOf = visibleKindOf(reading);
  const body = judgingFunction(call, (fn) => (kindOf(fn) === 'op' ? 'op' : undefined))?.body;
  const access = body === undefined ? undefined : contextAccessOf(body);
  const callee = peeled(call['callee']);
  if (body === undefined || access === undefined || callee === undefined) return false;
  const root = contextRootOf(callee, access);
  return root !== undefined && isStableContext(root, body, access, reading.sourceCode);
}

function ownedMessageOf(item: NodeRecord, reading: Reading): string | undefined {
  const call = peeled(item);
  if (call?.['type'] !== 'CallExpression') return undefined;
  if (coreMemberAt(call['callee'], reading) === 'run') return 'settledRun';
  return callsUse(call, reading) ? 'settledUse' : undefined;
}

function messageIdOf(call: NodeRecord, item: NodeRecord, reading: Reading): string {
  const owned = ownedMessageOf(item, reading);
  if (owned !== undefined) return owned;
  const place = judgingFunction(call, visibleKindOf(reading))?.kind;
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
          namespaces: coreNamespaces(program),
          imports: importedNames(program),
        };
        for (const root of globalRoots(globalScope, WATCHED)) {
          for (const promise of promiseReferences(root, sourceCode)) {
            const call = settledCall(promise);
            const item = call === undefined ? undefined : onlyItemOf(call);
            if (call === undefined || item === undefined) continue;
            if (reportedCombinator(sourceCode, call, reading.names) !== undefined) continue;
            context.report({ node: asNode(call), messageId: messageIdOf(call, item, reading) });
          }
        }
      },
    }),
  }),
);
