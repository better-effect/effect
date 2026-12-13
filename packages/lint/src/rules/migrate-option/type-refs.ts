import { identifierName, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { sharesFlags } from '../../kit/type-flags.ts';
import { excludesMember } from './representation.ts';
import { checkerOf, editOf, textOf, typeOfNode } from './scan.ts';
import type { Finding, Scan } from './scan.ts';

const KEYWORD_ARGUMENTS: ReadonlySet<string> = new Set([
  'TSStringKeyword',
  'TSNumberKeyword',
  'TSBooleanKeyword',
  'TSBigIntKeyword',
  'TSSymbolKeyword',
  'TSObjectKeyword',
]);

export function isOptionTypeReference(scan: Scan, node: NodeRecord): boolean {
  const name = node['typeName'];
  if (node['type'] !== 'TSTypeReference' || !isRecord(name)) return false;
  if (name['type'] !== 'TSQualifiedName') return false;
  const left = identifierName(name['left']);
  const bound = left === undefined ? undefined : scan.bindings.get(left);
  return bound?.module === 'Option' && identifierName(name['right']) === 'Option';
}

function typeArgumentsOf(node: NodeRecord): readonly NodeRecord[] {
  const list = node['typeArguments'] ?? node['typeParameters'];
  return isRecord(list) ? nodesOf(list['params']) : [];
}

function wrapsWhole(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent?.['type'] === 'TSArrayType' || parent?.['type'] === 'TSIntersectionType';
}

function argumentText(scan: Scan, argument: NodeRecord): string {
  const text = textOf(scan, argument);
  const type = argument['type'];
  return type === 'TSFunctionType' || type === 'TSConstructorType' ? `(${text})` : text;
}

type Decision = 'plain' | 'union' | 'undecided' | 'untyped';

function decideArgument(scan: Scan, argument: NodeRecord): Decision {
  const checker = checkerOf(scan);
  if (checker === undefined) {
    return KEYWORD_ARGUMENTS.has(String(argument['type'])) ? 'plain' : 'untyped';
  }
  const type = typeOfNode(scan, argument);
  if (type === undefined || sharesFlags(type, checker.getNeverType())) return 'undecided';
  return excludesMember(checker, type, checker.getUndefinedType(), scan.strict) ? 'plain' : 'union';
}

export function typeReferenceFinding(scan: Scan, node: NodeRecord): Finding {
  const [argument, ...rest] = typeArgumentsOf(node);
  if (argument === undefined || rest.length > 0) return { node, messageId: 'fallbackShape' };
  const decision = decideArgument(scan, argument);
  if (decision === 'untyped') return { node, messageId: 'needsTypes' };
  if (decision === 'undecided') return { node, messageId: 'fallbackRepresentation' };
  const text =
    decision === 'plain'
      ? `${argumentText(scan, argument)} | undefined`
      : `{ kind: 'some'; value: ${textOf(scan, argument)} } | { kind: 'none' }`;
  return {
    node,
    messageId: 'autoType',
    edit: editOf(node, wrapsWhole(node) ? `(${text})` : text),
  };
}

export function isNestedInOptionReference(scan: Scan, node: NodeRecord): boolean {
  let current = parentOf(node);
  while (current !== undefined) {
    if (isOptionTypeReference(scan, current)) return true;
    current = parentOf(current);
  }
  return false;
}
