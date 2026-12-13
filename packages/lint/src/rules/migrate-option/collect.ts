import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isRecord,
  parentOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { collectEffectBindings, resolveEffectMember } from '../../kit/effect-bindings.ts';
import { isProgramNode } from '../../kit/node-guards.ts';
import { getOrElseFinding, matchFinding } from './handlers.ts';
import {
  isNestedInOptionReference,
  isOptionTypeReference,
  typeReferenceFinding,
} from './type-refs.ts';
import { scanOf } from './scan.ts';
import type { Finding, Scan } from './scan.ts';
import { truthinessFindings } from './truthiness.ts';
import { valueCallFinding } from './value-calls.ts';

type ValueMember = 'some' | 'none' | 'isSome' | 'isNone';
type OptionMember = ValueMember | 'match' | 'getOrElse';

function isValueMember(member: string): member is ValueMember {
  return member === 'some' || member === 'none' || member === 'isSome' || member === 'isNone';
}

function isOptionMember(member: string): member is OptionMember {
  return isValueMember(member) || member === 'match' || member === 'getOrElse';
}

function reassignedNames(nodes: readonly NodeRecord[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of nodes) {
    const target = node['type'] === 'AssignmentExpression' ? node['left'] : node['argument'];
    const isWrite = node['type'] === 'AssignmentExpression' || node['type'] === 'UpdateExpression';
    const name = isWrite ? identifierName(target) : undefined;
    if (name !== undefined) names.add(name);
  }
  return names;
}

function optionMemberOf(scan: Scan, node: unknown): OptionMember | undefined {
  if (!isRecord(node)) return undefined;
  const used = resolveEffectMember(asNode(node), scan.bindings);
  return used?.module === 'Option' && isOptionMember(used.member) ? used.member : undefined;
}

function callFinding(scan: Scan, call: NodeRecord, member: OptionMember): Finding {
  if (member === 'match') return matchFinding(scan, call);
  if (member === 'getOrElse') return getOrElseFinding(scan, call);
  return valueCallFinding(scan, call, member);
}

function isCallee(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent?.['type'] === 'CallExpression' && parent['callee'] === node;
}

function findingsOf(scan: Scan, node: NodeRecord): readonly Finding[] {
  if (isOptionTypeReference(scan, node)) {
    return isNestedInOptionReference(scan, node) ? [] : [typeReferenceFinding(scan, node)];
  }
  if (node['type'] === 'CallExpression') {
    const member = optionMemberOf(scan, node['callee']);
    return member === undefined ? [] : [callFinding(scan, node, member)];
  }
  if (node['type'] === 'MemberExpression' && !isCallee(node)) {
    return optionMemberOf(scan, node) === undefined ? [] : [{ node, messageId: 'fallbackShape' }];
  }
  return truthinessFindings(scan, node);
}

export function collectFindings(context: Context, program: Node): readonly Finding[] {
  if (!isProgramNode(program)) return [];
  const nodes = descendantNodes(asRecord(program));
  const scan = scanOf(context, collectEffectBindings(program), reassignedNames(nodes));
  const found = nodes.flatMap((node) => findingsOf(scan, node));
  return found.some((finding) => finding.truthiness === true) ? found.map(withoutEdit) : found;
}

function withoutEdit(finding: Finding): Finding {
  return finding.truthiness === true
    ? { node: finding.node, messageId: finding.messageId, truthiness: true }
    : { node: finding.node, messageId: finding.messageId };
}
