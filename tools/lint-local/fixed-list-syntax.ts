import type { ESTree } from '@oxlint/plugins';
import { unwrap } from './module-state-syntax.ts';

export function bare(node: ESTree.Node): ESTree.Node {
  const inner = unwrap(node);
  return inner.type === 'ChainExpression' || inner.type === 'TSNonNullExpression'
    ? bare(inner.expression)
    : inner;
}

export function keyOf(member: ESTree.MemberExpression): string | undefined {
  return propertyKey({ computed: member.computed, key: member.property });
}

function propertyKey({
  computed,
  key,
}: Pick<ESTree.ObjectProperty, 'computed' | 'key'>): string | undefined {
  const target = bare(key);
  if (target.type === 'Literal') return typeof target.value === 'string' ? target.value : undefined;
  return !computed && target.type === 'Identifier' ? target.name : undefined;
}

export function partKey(part: Pick<ESTree.ObjectProperty, 'computed' | 'key'>): string | undefined {
  const target = bare(part.key);
  return target.type === 'Literal' && typeof target.value === 'number'
    ? String(target.value)
    : propertyKey(part);
}

export function partsOf(
  node: ESTree.ArrayExpression | ESTree.ObjectExpression,
): readonly (ESTree.ArrayExpressionElement | ESTree.ObjectPropertyKind)[] {
  return node.type === 'ArrayExpression' ? node.elements : node.properties;
}

export function expandedElements(
  node: ESTree.ArrayExpression,
): readonly ESTree.ArrayExpressionElement[] | undefined {
  const elements: ESTree.ArrayExpressionElement[] = [];
  for (const element of node.elements) {
    if (element?.type !== 'SpreadElement') {
      elements.push(element);
      continue;
    }
    const spread = bare(element.argument);
    if (spread.type !== 'ArrayExpression') return undefined;
    const expanded = expandedElements(spread);
    if (expanded === undefined) return undefined;
    elements.push(...expanded);
  }
  return elements;
}

export function isBoundIn(pattern: ESTree.Node, name: ESTree.Node | undefined): boolean {
  if (pattern === name) return true;
  if (pattern.type === 'AssignmentPattern') return isBoundIn(pattern.left, name);
  if (pattern.type === 'ArrayPattern') {
    return pattern.elements.some((element) => element !== null && isBoundIn(element, name));
  }
  return (
    pattern.type === 'ObjectPattern' &&
    pattern.properties.some((part) => part.type === 'Property' && isBoundIn(part.value, name))
  );
}

export function isWrittenText(node: ESTree.Node): boolean {
  if (node.type === 'Literal') return typeof node.value === 'string' && node.value !== '';
  return (
    node.type === 'TemplateLiteral' &&
    node.quasis.some((part) => typeof part.value.cooked === 'string' && part.value.cooked !== '')
  );
}
