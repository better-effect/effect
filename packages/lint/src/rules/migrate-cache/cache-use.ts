import type { Context, Node } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { enclosingFunction, localNameOf } from '../../kit/core-ops.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { programOf } from './hoist.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import {
  isFunctionExpression,
  propertyName,
  receiverText,
  replaceFix,
  textOf,
} from './cache-file.ts';
import type { Bindings, CacheFile, MakeMember } from './cache-file.ts';

function initOf(node: NodeRecord, name: string): NodeRecord | undefined {
  const id = node['id'];
  const init = node['init'];
  if (node['type'] !== 'VariableDeclarator' || !isRecord(id) || id['name'] !== name) {
    return undefined;
  }
  return isRecord(init) ? init : undefined;
}

function isCacheMake(use: EffectMember | undefined): boolean {
  return use?.module === 'Cache' && (use.member === 'make' || use.member === 'makeWith');
}

function constructionKind(call: NodeRecord, bindings: Bindings): 'memo' | MakeMember | undefined {
  const callee = call['callee'];
  if (call['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier' && isEmitted(callee['name'], 'memo')) return 'memo';
  const use = resolveEffectMember(asNode(callee), bindings);
  if (use?.module !== 'Cache') return undefined;
  return use.member === 'make' || use.member === 'makeWith' ? use.member : undefined;
}

function constructionLookup(call: NodeRecord, kind: 'memo' | MakeMember): unknown {
  const [first] = nodesOf(call['arguments']);
  if (kind !== 'make') return first;
  if (first?.['type'] !== 'ObjectExpression') return undefined;
  return nodesOf(first['properties']).find((property) => propertyName(property) === 'lookup')?.[
    'value'
  ];
}

function isKeylessConstruction(call: NodeRecord, bindings: Bindings): boolean {
  const kind = constructionKind(call, bindings);
  if (kind === undefined) return false;
  const lookup = constructionLookup(call, kind);
  return isRecord(lookup) && isFunctionExpression(lookup) && nodesOf(lookup['params']).length === 0;
}

function hasKeylessLookup(from: NodeRecord, name: string, bindings: Bindings): boolean {
  const root = programOf(from);
  if (root === undefined) return false;
  return descendantsOf(root).some((declarator) => {
    const init = initOf(declarator, name);
    return (
      init !== undefined &&
      [init, ...descendantsOf(init)].some((call) => isKeylessConstruction(call, bindings))
    );
  });
}

function isInertKey(key: NodeRecord): boolean {
  switch (key['type']) {
    case 'Literal':
    case 'Identifier':
      return true;
    case 'TemplateLiteral':
      return nodesOf(key['expressions']).length === 0;
    case 'MemberExpression':
      return key['computed'] !== true && isRecord(key['object']) && isInertKey(key['object']);
    default:
      return false;
  }
}

function keyedReplacement(
  file: CacheFile,
  node: NodeRecord,
  member: string,
  cache: NodeRecord,
  key: NodeRecord,
): string | undefined {
  if (member !== 'get' && member !== 'invalidate') return undefined;
  const receiver = receiverText(file, cache);
  const keyless =
    cache['type'] === 'Identifier' && hasKeylessLookup(node, String(cache['name']), file.bindings);
  if (keyless && !isInertKey(key)) return undefined;
  const keyText = keyless ? '' : textOf(file, key);
  return member === 'get' ? `${receiver}(${keyText})` : `${receiver}.invalidate(${keyText})`;
}

function memberReplacement(file: CacheFile, node: NodeRecord, member: string): string | undefined {
  const args = nodesOf(node['arguments']);
  const [cache, key] = args;
  if (cache === undefined || args.some((arg) => arg['type'] === 'SpreadElement')) return undefined;
  if (args.length === 1) {
    return member === 'invalidateAll' ? `${receiverText(file, cache)}.clear()` : undefined;
  }
  return args.length === 2 && key !== undefined
    ? keyedReplacement(file, node, member, cache, key)
    : undefined;
}

function callMessageId(member: string): 'autoCacheGet' | 'autoCacheClear' | 'autoCacheMember' {
  if (member === 'get') return 'autoCacheGet';
  if (member === 'invalidateAll') return 'autoCacheClear';
  return 'autoCacheMember';
}

export function migrateCall(
  context: Context,
  file: CacheFile,
  node: NodeRecord,
  member: string,
): void {
  const replacement = memberReplacement(file, node, member);
  if (replacement === undefined) {
    context.report({ node: asNode(node), messageId: 'fallbackCacheMember' });
    return;
  }
  context.report({
    node: asNode(node),
    messageId: callMessageId(member),
    fix: replaceFix(node, replacement),
  });
}

function isCacheConstruction(from: NodeRecord, name: string, bindings: Bindings): boolean {
  const root = programOf(from);
  if (root === undefined) return false;
  return descendantsOf(root).some((node) => {
    const init = initOf(node, name);
    const callee = init?.['callee'];
    if (init?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
    return (
      callee['type'] === 'MemberExpression' &&
      isCacheMake(resolveEffectMember(asNode(callee), bindings))
    );
  });
}

function isMemoRead(node: unknown, from: NodeRecord, file: CacheFile): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'Identifier' &&
    (file.hinted.has(String(node['name'])) ||
      isCacheConstruction(from, String(node['name']), file.bindings))
  );
}

export function checkYield(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const argument = record['argument'];
  if (record['delegate'] !== true || !isMemoRead(argument, record, file)) return;
  context.report({
    node,
    messageId: 'autoMemo',
    fix: replaceFix(record, textOf(file, argument)),
  });
}

function usedIdentifier(call: unknown): NodeRecord | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression') return undefined;
  const callee = call['callee'];
  const args = nodesOf(call['arguments']);
  const [only] = args;
  const useName = localNameOf(enclosingFunction(call), 'use');
  if (!isRecord(callee) || callee['type'] !== 'Identifier' || callee['name'] !== useName) {
    return undefined;
  }
  return args.length === 1 && only?.['type'] === 'Identifier' ? only : undefined;
}

export function checkAwait(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const only = usedIdentifier(record['argument']);
  if (only === undefined || !file.hinted.has(String(only['name']))) return;
  context.report({ node, messageId: 'autoMemo', fix: replaceFix(record, textOf(file, only)) });
}
