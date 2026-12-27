import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, literalOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { floatingOwnedCall, stableOpContext } from './core-callee.ts';
import { isContextCallee } from './core-ops.ts';
import type { CoreNames } from './core-ops.ts';

export interface OwnedValue {
  readonly exported: string;
  readonly chained: boolean;
}

const CHAIN_METHODS: ReadonlySet<string> = new Set(['then', 'catch', 'finally']);

function chainMethodOf(callee: NodeRecord): string | undefined {
  if (callee['type'] !== 'MemberExpression') return undefined;
  const property = callee['property'];
  return callee['computed'] === true ? literalOf(property) : identifierName(property);
}

function chainReceiverOf(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const method = chainMethodOf(callee);
  if (method === undefined || !CHAIN_METHODS.has(method)) return undefined;
  const receiver = callee['object'];
  return isRecord(receiver) && receiver['type'] === 'CallExpression' ? receiver : undefined;
}

function chainRootOf(call: NodeRecord): NodeRecord | undefined {
  let current = chainReceiverOf(call);
  while (current !== undefined) {
    const receiver = chainReceiverOf(current);
    if (receiver === undefined) return current;
    current = receiver;
  }
  return undefined;
}

export function floatingOwnedValue(
  sourceCode: SourceCode,
  call: NodeRecord,
  names: CoreNames,
): OwnedValue | undefined {
  const direct = floatingOwnedCall(sourceCode, call, names);
  if (direct !== undefined) return { exported: direct, chained: false };
  const root = chainRootOf(call);
  if (root === undefined) return undefined;
  const access = stableOpContext(sourceCode, root, names)?.access;
  if (access === undefined) return undefined;
  return isContextCallee(root['callee'], access, 'use')
    ? { exported: 'use', chained: true }
    : undefined;
}
