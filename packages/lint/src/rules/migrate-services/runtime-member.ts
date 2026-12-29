import { identifierName, nodesOf, parentOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { unwrapped } from '../../kit/local-binding.ts';

export interface RuntimeFinding {
  readonly node: NodeRecord;
  readonly messageId: 'fallbackRuntimeMember' | 'fallbackExitUsage';
  readonly data: Readonly<Record<string, string>>;
}

export interface ValueSlot {
  readonly node: NodeRecord;
  readonly branched: boolean;
}

const MAPPED_METHODS: ReadonlySet<string> = new Set(['runPromise', 'runPromiseExit', 'dispose']);

const BRANCH_FIELDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['AwaitExpression', ['argument']],
  ['ChainExpression', ['expression']],
  ['ConditionalExpression', ['consequent', 'alternate']],
  ['LogicalExpression', ['left', 'right']],
]);

function isBranchOf(parent: NodeRecord, value: NodeRecord): boolean {
  if (parent['type'] === 'SequenceExpression') {
    return nodesOf(parent['expressions']).at(-1) === value;
  }
  const fields = BRANCH_FIELDS.get(String(parent['type'])) ?? [];
  return fields.some((field) => parent[field] === value);
}

export function slotOf(value: NodeRecord): ValueSlot {
  let node = value;
  let branched = false;
  for (let parent = parentOf(node); parent !== undefined; parent = parentOf(node)) {
    const isBranch = isBranchOf(parent, node);
    if (!isBranch && unwrapped(parent) !== unwrapped(node)) break;
    branched ||= isBranch;
    node = parent;
  }
  return { node, branched };
}

export function memberFinding(member: NodeRecord, at: NodeRecord): RuntimeFinding {
  const method =
    member['computed'] === true
      ? stringTextOf(member['property'])
      : identifierName(member['property']);
  const api = `ManagedRuntime.${String(method)}`;
  return { node: at, messageId: 'fallbackRuntimeMember', data: { api } };
}

export function directMemberFindings(value: NodeRecord): readonly RuntimeFinding[] {
  const { node } = slotOf(value);
  const member = parentOf(node);
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== node) return [];
  const method =
    member['computed'] === true
      ? stringTextOf(member['property'])
      : identifierName(member['property']);
  if (method === undefined || MAPPED_METHODS.has(method)) return [];
  const call = parentOf(member);
  const isCall = call?.['type'] === 'CallExpression' && call['callee'] === member;
  return [memberFinding(member, isCall ? call : member)];
}
