import type { Context } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredVariable } from './suggest.ts';
import type { ClockMember } from './suggest.ts';

type AmbientSource = 'Date.now' | 'new Date' | 'setTimeout' | 'setInterval' | 'Math.random';

/** One ambient use found at a node. */
export interface Classified {
  readonly source: AmbientSource;
  readonly member?: ClockMember;
  readonly wrap?: boolean;
}

type Scoped = Context['sourceCode']['getScope'];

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

/** Builds the classifier of one file: which ambient source (if any) a node is. */
export function makeClassifier(context: Context): (node: NodeRecord) => Classified | undefined {
  const isGlobal = (name: string, at: NodeRecord): boolean =>
    declaredVariable(context.sourceCode.getScope(asNode(at) as Parameters<Scoped>[0]), name) ===
    undefined;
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
    return classifyTimer(node);
  };
}
