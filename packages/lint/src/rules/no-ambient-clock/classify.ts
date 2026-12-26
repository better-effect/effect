import type { Context, Node } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeAt } from '../../kit/node-guards.ts';
import { declaredVariable } from './suggest.ts';
import type { ClockMember } from './suggest.ts';
import { makeCryptoClassifier } from './crypto-source.ts';
import type { CryptoSource } from './crypto-source.ts';

export type AmbientSource =
  | 'Date.now'
  | 'new Date'
  | 'setTimeout'
  | 'setInterval'
  | 'Math.random'
  | CryptoSource;

export interface Classified {
  readonly source: AmbientSource;
  readonly member?: ClockMember;
  readonly wrap?: boolean;
}

function memberCallShape(node: NodeRecord, object: string, property: string): boolean {
  const callee = node['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return false;
  }
  const target = callee['object'];
  const name = callee['property'];
  return (
    isRecord(target) &&
    target['type'] === 'Identifier' &&
    target['name'] === object &&
    isRecord(name) &&
    name['name'] === property
  );
}

export function makeClassifier(
  context: Context,
  program: Node,
): (node: NodeRecord) => Classified | undefined {
  const classifyCrypto = makeCryptoClassifier(context, program);
  const isGlobal = (name: string, at: NodeRecord): boolean =>
    declaredVariable(scopeAt(context.sourceCode, at), name) === undefined;
  const memberCall = (node: NodeRecord, object: string, property: string): boolean =>
    memberCallShape(node, object, property) && isGlobal(object, node);
  const classifyNew = (node: NodeRecord): Classified | undefined => {
    const callee = node['callee'];
    const args = node['arguments'];
    return isRecord(callee) &&
      callee['type'] === 'Identifier' &&
      callee['name'] === 'Date' &&
      Array.isArray(args) &&
      args.length === 0 &&
      isGlobal('Date', node)
      ? { source: 'new Date', member: 'now', wrap: true }
      : undefined;
  };
  const classifyTimer = (node: NodeRecord): Classified | undefined => {
    const callee = node['callee'];
    if (!isRecord(callee) || callee['type'] !== 'Identifier') return undefined;
    for (const timer of ['setTimeout', 'setInterval'] as const) {
      if (callee['name'] === timer && isGlobal(timer, node)) return { source: timer };
    }
    return undefined;
  };
  return (node) => {
    if (node['type'] === 'NewExpression') return classifyNew(node);
    if (node['type'] !== 'CallExpression') return undefined;
    if (memberCall(node, 'Date', 'now')) return { source: 'Date.now', member: 'now' };
    if (memberCall(node, 'Math', 'random')) return { source: 'Math.random', member: 'random' };
    const crypto = classifyCrypto(node);
    if (crypto !== undefined) return { source: crypto };
    return classifyTimer(node);
  };
}
