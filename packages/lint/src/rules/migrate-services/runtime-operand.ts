import type { SourceCode } from '@oxlint/plugins';
import { descendantNodes, identifierName, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { referenceTo, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { someOutsideFunctions } from '../../kit/scan.ts';

const WRAPPER_PARAMETER = 'use';

function readsOuterUse(sourceCode: SourceCode, operand: NodeRecord): boolean {
  const around = scopeAt(sourceCode, parentOf(operand) ?? operand);
  const outer = visibleVariable(around, WRAPPER_PARAMETER);
  return [operand, ...descendantNodes(operand)].some(
    (node) =>
      identifierName(node) === WRAPPER_PARAMETER &&
      referenceTo(node, scopeAt(sourceCode, node)) !== undefined &&
      visibleVariable(scopeAt(sourceCode, node), WRAPPER_PARAMETER) === outer,
  );
}

export function movesIntoWrapper(sourceCode: SourceCode, operand: NodeRecord): boolean {
  return (
    !someOutsideFunctions(operand, (node) => node['type'] === 'YieldExpression') &&
    !readsOuterUse(sourceCode, operand)
  );
}
