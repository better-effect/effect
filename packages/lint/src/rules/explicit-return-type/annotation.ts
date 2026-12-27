import { settleSync } from '@better-effect/kernel';
import type { Fixer, SourceCode } from '@oxlint/plugins';
import type { Node as TsNode, SignatureDeclaration } from 'typescript';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { TypedServices } from '../../kit/typed.ts';

export function isSignatureDeclaration(node: TsNode): node is SignatureDeclaration {
  return 'parameters' in node && Array.isArray(node.parameters);
}

function printReturnType(services: TypedServices, fn: NodeRecord): string | undefined {
  const declaration = services.toTsNode(asNode(fn));
  if (!isSignatureDeclaration(declaration)) return undefined;
  const signature = services.checker.getSignatureFromDeclaration(declaration);
  if (signature === undefined) return undefined;
  const text = services.checker.typeToString(services.checker.getReturnTypeOfSignature(signature));
  return text.includes('import(') || /\bany\b/.test(text) || text === '' ? undefined : text;
}

export function printedReturnType(services: TypedServices, fn: NodeRecord): string | undefined {
  const read = settleSync(() => printReturnType(services, fn));
  return read.kind === 'ok' ? read.value : undefined;
}

function afterParameterList(sourceCode: SourceCode, fn: NodeRecord): number | undefined {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  const bodyNode = asNode(body);
  const before =
    fn['type'] === 'ArrowFunctionExpression'
      ? sourceCode.getTokenBefore(bodyNode, { filter: (token) => token.value === '=>' })
      : sourceCode.getTokenBefore(bodyNode);
  const arrowOrParen =
    fn['type'] === 'ArrowFunctionExpression' && before !== null
      ? sourceCode.getTokenBefore(before)
      : before;
  return arrowOrParen !== null && arrowOrParen.value === ')' ? arrowOrParen.range[1] : undefined;
}

export function insertReturnType(
  sourceCode: SourceCode,
  fn: NodeRecord,
  type: string,
): ((fixer: Fixer) => ReturnType<Fixer['insertTextAfterRange']>) | undefined {
  const offset = afterParameterList(sourceCode, fn);
  if (offset === undefined) return undefined;
  return (fixer) => fixer.insertTextAfterRange([offset, offset], `: ${type}`);
}
