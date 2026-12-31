import type { Context, ESTree } from '@oxlint/plugins';
import { isNode, keyOf } from './module-state-syntax.ts';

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

function isJoinCall(member: ESTree.MemberExpression): boolean {
  const { parent } = member;
  return (
    parent.type === 'CallExpression' &&
    parent.callee === member &&
    keyOf(member) === TYPE_KEEPING_METHOD
  );
}

export function keepsType(node: ESTree.Node): boolean {
  const { parent } = node;
  if (parent === null) return false;
  if (parent.type === 'MemberExpression' && parent.object === node && !parent.computed) {
    return isJoinCall(parent) || keepsType(parent);
  }
  if (parent.type !== 'BinaryExpression' && parent.type !== 'UnaryExpression') return false;
  return TYPE_KEEPING_OPERATORS.includes(parent.operator);
}

export const VAR_CONTAINERS: readonly string[] = Object.freeze([
  'BlockStatement',
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'LabeledStatement',
  'SwitchStatement',
  'SwitchCase',
  'TryStatement',
  'CatchClause',
  'ExportNamedDeclaration',
]);

export const VAR_CONTAINER_KEYS: readonly string[] = Object.freeze([
  'body',
  'consequent',
  'alternate',
  'init',
  'left',
  'cases',
  'block',
  'handler',
  'finalizer',
  'declaration',
]);

export function moduleVarsOf(node: ESTree.Node): readonly ESTree.VariableDeclaration[] {
  if (node.type === 'VariableDeclaration') return node.kind === 'var' ? [node] : [];
  if (!VAR_CONTAINERS.includes(node.type)) return [];
  return VAR_CONTAINER_KEYS.flatMap((key) => {
    const value: unknown = Reflect.get(node, key);
    return [value].flat();
  })
    .filter(isNode)
    .flatMap(moduleVarsOf);
}

export function namesOf(pattern: unknown): readonly string[] {
  if (!isNode(pattern)) return [];
  if (pattern.type === 'Identifier') return [pattern.name];
  if (pattern.type === 'ObjectPattern') {
    return pattern.properties.flatMap((property) =>
      namesOf(property.type === 'RestElement' ? property.argument : property.value),
    );
  }
  if (pattern.type === 'ArrayPattern') return pattern.elements.flatMap(namesOf);
  if (pattern.type === 'RestElement') return namesOf(pattern.argument);
  return pattern.type === 'AssignmentPattern' ? namesOf(pattern.left) : [];
}

export function declaratorNames(declaration: ESTree.VariableDeclaration): readonly string[] {
  return declaration.declarations.flatMap((declarator) => namesOf(declarator.id));
}

export function declarationOf(statement: ESTree.Node): ESTree.Node {
  const exported =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
      ? statement.declaration
      : null;
  return exported ?? statement;
}

const NAMED_DECLARATIONS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
]);

export function boundNamesOf(statement: ESTree.Node): readonly string[] {
  const node = declarationOf(statement);
  if (node.type === 'ImportDeclaration') {
    return node.specifiers.map((specifier) => specifier.local.name);
  }
  if (node.type === 'VariableDeclaration') return declaratorNames(node);
  return NAMED_DECLARATIONS.includes(node.type) ? namesOf(Reflect.get(node, 'id')) : [];
}

type Scope = ReturnType<Context['sourceCode']['getScope']>;

type Reference = Scope['references'][number];

function referenceAt(scope: Scope | null, name: ESTree.Node): Reference | undefined {
  if (scope === null) return undefined;
  return (
    scope.references.find((reference) => reference.identifier === name) ??
    referenceAt(scope.upper, name)
  );
}

export function hidesBuiltIn(name: ESTree.Node, context: Context): boolean {
  const reference = referenceAt(context.sourceCode.getScope(name), name);
  if (reference === undefined) return true;
  return (reference.resolved?.defs.length ?? 0) > 0;
}
