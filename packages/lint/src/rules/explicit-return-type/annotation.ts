import type { Fixer, SourceCode } from '@oxlint/plugins';
import type { SignatureDeclaration } from 'typescript';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { TypedServices } from '../../kit/typed.ts';

/** Printed return type of a function, or undefined when it cannot be written faithfully in source. */
export function printedReturnType(services: TypedServices, fn: NodeRecord): string | undefined {
  try {
    const declaration = services.toTsNode(asNode(fn)) as SignatureDeclaration;
    const signature = services.checker.getSignatureFromDeclaration(declaration);
    if (signature === undefined) return undefined;
    const text = services.checker.typeToString(
      services.checker.getReturnTypeOfSignature(signature),
    );
    return text.includes('import(') || /\bany\b/.test(text) || text === '' ? undefined : text;
  } catch {
    return undefined;
  }
}

/** Offset just after the `)` closing the parameter list of `fn`, or undefined when there is none (`x => x`). */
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

/** Suggestion fix inserting `: <type>` after the parameter list, or undefined when the position is not found. */
export function insertReturnType(
  sourceCode: SourceCode,
  fn: NodeRecord,
  type: string,
): ((fixer: Fixer) => ReturnType<Fixer['insertTextAfterRange']>) | undefined {
  const offset = afterParameterList(sourceCode, fn);
  if (offset === undefined) return undefined;
  return (fixer) => fixer.insertTextAfterRange([offset, offset], `: ${type}`);
}
