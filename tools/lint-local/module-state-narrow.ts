import type { Context, ESTree, Fix, Fixer } from '@oxlint/plugins';
import { FREEZE_CALLEE, keyOf } from './module-state-syntax.ts';

export const CONST_SUFFIX = ' as const';

export const TYPE_KEEPING_OPERATORS: readonly string[] = Object.freeze([
  '+',
  '-',
  '*',
  '/',
  '%',
  '**',
  '<',
  '<=',
  '>',
  '>=',
]);

export const TYPE_KEEPING_METHOD = 'join';

export interface Repair {
  readonly kind: 'freeze' | 'const';
  readonly node: ESTree.Node;
}

function memberChainOf(identifier: ESTree.Node): ESTree.Node {
  let node = identifier;
  while (
    node.parent?.type === 'MemberExpression' &&
    node.parent.object === node &&
    !node.parent.computed
  ) {
    node = node.parent;
  }
  return node;
}

function keepsType(identifier: ESTree.Node): boolean {
  const node = memberChainOf(identifier);
  const { parent } = node;
  if (parent?.type === 'BinaryExpression') {
    return TYPE_KEEPING_OPERATORS.includes(parent.operator);
  }
  if (parent?.type !== 'CallExpression' || parent.callee !== node) return false;
  return node.type === 'MemberExpression' && keyOf(node) === TYPE_KEEPING_METHOD;
}

export function mayNarrow(declarator: ESTree.VariableDeclarator, context: Context): boolean {
  if (declarator.parent.parent?.type === 'ExportNamedDeclaration') return false;
  return context.sourceCode
    .getDeclaredVariables(declarator)
    .flatMap((variable) => variable.references)
    .filter((reference) => !reference.init)
    .every((reference) => keepsType(reference.identifier));
}

function needsParentheses(node: ESTree.Node): boolean {
  const type = node.parent?.type;
  return type === 'BinaryExpression' || type === 'UnaryExpression';
}

function insertionsOf(fixer: Fixer, { kind, node }: Repair): readonly Fix[] {
  if (kind === 'freeze') {
    return [fixer.insertTextBefore(node, `${FREEZE_CALLEE}(`), fixer.insertTextAfter(node, ')')];
  }
  if (!needsParentheses(node)) return [fixer.insertTextAfter(node, CONST_SUFFIX)];
  return [fixer.insertTextBefore(node, '('), fixer.insertTextAfter(node, `${CONST_SUFFIX})`)];
}

export function repairing(fixer: Fixer, repairs: readonly Repair[]): Fix[] {
  return repairs
    .flatMap((repair) => insertionsOf(fixer, repair))
    .toSorted((left, right) => {
      const start = left.range[0] - right.range[0];
      if (start !== 0 && !Number.isNaN(start)) return start;
      return left.range[1] - right.range[1];
    });
}
