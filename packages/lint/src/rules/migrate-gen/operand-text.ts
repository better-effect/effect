import { asNode, identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { SourceCode } from '@oxlint/plugins';

function memberTypeText(source: SourceCode, node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const annotation = node['typeAnnotation'];
  const inner = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(inner) ? source.getText(asNode(inner)) : undefined;
}

/** The type literal given as the first type argument of `inner` (`op<{ ... }>`), or undefined. */
function typeLiteralArgument(inner: unknown): NodeRecord | undefined {
  if (!isRecord(inner)) return undefined;
  const holder = inner['typeArguments'] ?? inner['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  const literal: unknown = params[0];
  return isRecord(literal) && literal['type'] === 'TSTypeLiteral' ? literal : undefined;
}

/** Spec members declared by the type argument of an inline `op<S>()(...)` operand. */
export function inlineOpSpec(
  source: SourceCode,
  operand: NodeRecord,
): { errors?: string; deps?: string } {
  const literal = typeLiteralArgument(operand['callee']);
  if (literal === undefined) return {};
  const spec: { errors?: string; deps?: string } = {};
  for (const member of literal['members'] as readonly NodeRecord[]) {
    const key = identifierName(member['key']);
    const text = memberTypeText(source, member);
    if (text !== undefined && (key === 'errors' || key === 'deps')) spec[key] = text;
  }
  return spec;
}

/** `text` (the source of `node`) called with no arguments: bare for a name or a member, else parenthesised. */
export function calledText(node: NodeRecord, text: string): string {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
    ? `${text}()`
    : `(${text})()`;
}
