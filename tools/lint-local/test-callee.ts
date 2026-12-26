import type { Context, ESTree, Scope } from '@oxlint/plugins';
import { keyOf, unwrap } from './module-state-syntax.ts';

const TEST_PACKAGE = '@rstest/core';

type Definition = Scope['variables'][number]['defs'][number];

interface Base {
  readonly node: ESTree.Node;
  readonly member: string | undefined;
}

function baseOf(node: ESTree.Node, member?: string): Base {
  const target = unwrap(node);
  if (target.type === 'MemberExpression') return baseOf(target.object, keyOf(target));
  if (target.type === 'CallExpression') return baseOf(target.callee, member);
  if (target.type === 'TaggedTemplateExpression') return baseOf(target.tag, member);
  if (target.type === 'ConditionalExpression') return baseOf(target.consequent, member);
  return { node: target, member };
}

function definitionOf(node: ESTree.Node, name: string, context: Context): Definition | undefined {
  let scope: Scope | null = context.sourceCode.getScope(node);
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined) return found.defs[0];
    scope = scope.upper;
  }
  return undefined;
}

function importedName({ node, parent }: Definition, member?: string): string | undefined {
  if (parent?.type !== 'ImportDeclaration') return undefined;
  if (parent.source.value !== TEST_PACKAGE) return undefined;
  if (node.type === 'ImportNamespaceSpecifier') return member;
  if (node.type !== 'ImportSpecifier') return undefined;
  const { imported } = node;
  return imported.type === 'Literal' ? imported.value : imported.name;
}

export function testFunctionOf(callee: ESTree.Node, context: Context): string | undefined {
  const { node, member } = baseOf(callee);
  if (node.type !== 'Identifier') return undefined;
  const definition = definitionOf(node, node.name, context);
  if (definition === undefined) return node.name;
  if (definition.type === 'ImportBinding') return importedName(definition, member);
  const declared = definition.node;
  if (declared.type !== 'VariableDeclarator' || declared.id.type !== 'Identifier') return undefined;
  if (declared.init === null || node.range[0] < declared.range[1]) return undefined;
  return testFunctionOf(declared.init, context);
}
