import type { SourceCode } from '@oxlint/plugins';
import {
  descendantNodes,
  identifierName,
  isMemberPropertyName,
  isPlainPropertyKey,
  parentOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { someOutsideFunctions } from '../../kit/scan.ts';

const WRAPPER_PARAMETER = 'use';

function isValueRead(node: NodeRecord): boolean {
  if (identifierName(node) !== WRAPPER_PARAMETER) return false;
  const parent = parentOf(node);
  if (isMemberPropertyName(node, parent)) return false;
  return !isPlainPropertyKey(node, parent) || parent?.['shorthand'] === true;
}

function readsOuterUse(sourceCode: SourceCode, operand: NodeRecord): boolean {
  const around = scopeAt(sourceCode, parentOf(operand) ?? operand);
  const outer = visibleVariable(around, WRAPPER_PARAMETER);
  if (outer === undefined) return false;
  return [operand, ...descendantNodes(operand)].some(
    (node) =>
      isValueRead(node) && visibleVariable(scopeAt(sourceCode, node), WRAPPER_PARAMETER) === outer,
  );
}

export function movesIntoWrapper(sourceCode: SourceCode, operand: NodeRecord): boolean {
  return (
    !someOutsideFunctions(operand, (node) => node['type'] === 'YieldExpression') &&
    !readsOuterUse(sourceCode, operand)
  );
}

export function isSettledName(sourceCode: SourceCode, operand: NodeRecord): boolean {
  const name = identifierName(operand);
  if (name === undefined) return false;
  const declaration = visibleVariable(scopeAt(sourceCode, operand), name)?.defs[0]?.parent;
  return (
    declaration?.type === 'VariableDeclaration' &&
    declaration.kind === 'const' &&
    declaration.declare !== true
  );
}
