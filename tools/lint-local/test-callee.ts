import type { Context, ESTree, Scope } from '@oxlint/plugins';
import { keyOf, unwrap } from './module-state-syntax.ts';

const TEST_PACKAGE = '@rstest/core';
const TEST_FUNCTIONS: readonly string[] = Object.freeze(['describe', 'it', 'test']);
const DIRECT_MEMBERS: readonly string[] = Object.freeze([
  'only',
  'skip',
  'todo',
  'concurrent',
  'sequential',
  'fails',
]);
const FACTORY_MEMBERS: readonly string[] = Object.freeze([
  'each',
  'for',
  'runIf',
  'skipIf',
  'extend',
]);

type Variable = Scope['variables'][number];
type Definition = Variable['defs'][number];

type Binding =
  | { readonly kind: 'namespace' }
  | { readonly kind: 'title' | 'factory'; readonly name: string };

function named(name: string): Binding | undefined {
  return TEST_FUNCTIONS.includes(name) ? { kind: 'title', name } : undefined;
}

function variableOf(node: ESTree.Node, name: string, context: Context): Variable | undefined {
  let scope: Scope | null = context.sourceCode.getScope(node);
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined) return found;
    scope = scope.upper;
  }
  return undefined;
}

function importedBinding({ node, parent }: Definition): Binding | undefined {
  if (parent?.type !== 'ImportDeclaration') return undefined;
  if (parent.source.value !== TEST_PACKAGE) return undefined;
  if (node.type === 'ImportNamespaceSpecifier') return { kind: 'namespace' };
  if (node.type !== 'ImportSpecifier') return undefined;
  const { imported } = node;
  return named(imported.type === 'Literal' ? imported.value : imported.name);
}

function identifierBinding(node: ESTree.Node, name: string, context: Context): Binding | undefined {
  const variable = variableOf(node, name, context);
  const definition = variable?.defs[0];
  if (variable === undefined || definition === undefined) return named(name);
  if (definition.type === 'ImportBinding') return importedBinding(definition);
  return aliasBinding(node, variable, definition, context);
}

function aliasBinding(
  node: ESTree.Node,
  variable: Variable,
  definition: Definition,
  context: Context,
): Binding | undefined {
  const declared = definition.node;
  if (declared.type !== 'VariableDeclarator' || declared.id.type !== 'Identifier') return undefined;
  if (declared.init === null || node.range[0] < declared.range[1]) return undefined;
  const rewritten = variable.references.some((reference) => reference.isWrite() && !reference.init);
  if (rewritten || variable.defs.length > 1) return undefined;
  return bindingOf(declared.init, context);
}

function memberBinding(owner: Binding | undefined, key: string): Binding | undefined {
  if (owner?.kind === 'namespace') return named(key);
  if (owner?.kind !== 'title') return undefined;
  if (DIRECT_MEMBERS.includes(key)) return owner;
  return FACTORY_MEMBERS.includes(key) ? { kind: 'factory', name: owner.name } : undefined;
}

function productOf(factory: Binding | undefined): Binding | undefined {
  return factory?.kind === 'factory' ? { kind: 'title', name: factory.name } : undefined;
}

function sharedBinding(one: Binding | undefined, other: Binding | undefined): Binding | undefined {
  if (one === undefined || one.kind === 'namespace') return undefined;
  if (other?.kind !== one.kind || other.name !== one.name) return undefined;
  return one;
}

function bindingOf(expression: ESTree.Node, context: Context): Binding | undefined {
  const node = unwrap(expression);
  if (node.type === 'Identifier') return identifierBinding(node, node.name, context);
  if (node.type === 'MemberExpression') {
    return memberBinding(bindingOf(node.object, context), keyOf(node) ?? '');
  }
  if (node.type === 'CallExpression') return productOf(bindingOf(node.callee, context));
  if (node.type === 'TaggedTemplateExpression') return productOf(bindingOf(node.tag, context));
  if (node.type !== 'ConditionalExpression') return undefined;
  return sharedBinding(bindingOf(node.consequent, context), bindingOf(node.alternate, context));
}

export function testFunctionOf(callee: ESTree.Node, context: Context): string | undefined {
  const binding = bindingOf(callee, context);
  return binding?.kind === 'title' ? binding.name : undefined;
}
