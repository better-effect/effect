import { identifierName, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { commentFreeText } from '../../kit/comment-free-text.ts';
import type { SourceCode } from '@oxlint/plugins';

function memberTypeText(source: SourceCode, node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const annotation = node['typeAnnotation'];
  const inner = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(inner) ? commentFreeText(source, rangeOf(inner)) : undefined;
}

function typeLiteralArgument(inner: unknown): NodeRecord | undefined {
  if (!isRecord(inner)) return undefined;
  const holder = inner['typeArguments'] ?? inner['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  const literal: unknown = params[0];
  return isRecord(literal) && literal['type'] === 'TSTypeLiteral' ? literal : undefined;
}

export function inlineOpSpec(
  source: SourceCode,
  operand: NodeRecord,
): { errors?: string; deps?: string } {
  const literal = typeLiteralArgument(operand['callee']);
  if (literal === undefined) return {};
  const spec: { errors?: string; deps?: string } = {};
  for (const member of nodesOf(literal['members'])) {
    const key = identifierName(member['key']);
    const text = memberTypeText(source, member);
    if (text !== undefined && (key === 'errors' || key === 'deps')) spec[key] = text;
  }
  return spec;
}

export function calledText(node: NodeRecord, text: string): string {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
    ? `${text}()`
    : `(${text})()`;
}
