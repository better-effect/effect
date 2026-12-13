import { isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isOptionLike } from './representation.ts';
import { checkerOf, typeOfNode } from './scan.ts';
import type { Finding, Scan } from './scan.ts';

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=']);
const LOGICAL: ReadonlySet<string> = new Set(['&&', '||']);

function testOf(node: NodeRecord): readonly NodeRecord[] {
  const test = node['test'];
  return isRecord(test) ? [test] : [];
}

function negatedOf(node: NodeRecord): readonly NodeRecord[] {
  const argument = node['argument'];
  return node['operator'] === '!' && isRecord(argument) ? [argument] : [];
}

function operatorOperands(node: NodeRecord, operators: ReadonlySet<string>): readonly NodeRecord[] {
  const operator = node['operator'];
  return typeof operator === 'string' && operators.has(operator)
    ? nodesOf([node['left'], node['right']])
    : [];
}

function operandsOf(node: NodeRecord): readonly NodeRecord[] {
  if (node['type'] === 'IfStatement' || node['type'] === 'ConditionalExpression') {
    return testOf(node);
  }
  if (node['type'] === 'UnaryExpression') return negatedOf(node);
  if (node['type'] === 'BinaryExpression') return operatorOperands(node, COMPARISONS);
  if (node['type'] === 'LogicalExpression') return operatorOperands(node, LOGICAL);
  return [];
}

function isOptionOperand(scan: Scan, operand: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, operand);
  return checker !== undefined && type !== undefined && isOptionLike(checker, type);
}

export function truthinessFindings(scan: Scan, node: NodeRecord): readonly Finding[] {
  const [first] = operandsOf(node).filter((operand) => isOptionOperand(scan, operand));
  return first === undefined
    ? []
    : [{ node: first, messageId: 'fallbackTruthiness', truthiness: true }];
}
