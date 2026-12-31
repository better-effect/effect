import type { Context, ESTree } from '@oxlint/plugins';
import {
  declaresErrorFactory,
  ERROR_FACTORY,
  importsErrorFactory,
} from './module-state-error-base.ts';
import { isNode } from './module-state-syntax.ts';
import type { TypeName } from './readonly-type.ts';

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

export function reportRebindable(program: ESTree.Program, context: Context): ReadonlySet<string> {
  const vars = program.body.flatMap(moduleVarsOf);
  const lets = program.body
    .map(declarationOf)
    .filter((node) => node.type === 'VariableDeclaration')
    .filter((node) => node.kind === 'let');
  for (const declaration of [...lets, ...vars]) {
    for (const node of declaration.declarations) context.report({ node, messageId: 'moduleLet' });
  }
  return new Set([...program.body.flatMap(boundNamesOf), ...vars.flatMap(declaratorNames)]);
}

export function approvesErrorFactory(program: ESTree.Program, context: Context): boolean {
  const binding = program.body.find((statement) => boundNamesOf(statement).includes(ERROR_FACTORY));
  return (
    binding !== undefined &&
    (importsErrorFactory(binding) || declaresErrorFactory(declarationOf(binding), context.filename))
  );
}

export function hidesBuiltIn(name: TypeName, context: Context): boolean {
  let scope: ReturnType<Context['sourceCode']['getScope']> | null =
    context.sourceCode.getScope(name);
  while (scope !== null) {
    const found = scope.references.find(
      (reference) => reference.identifier.range[0] === name.range[0],
    );
    if (found !== undefined) return (found.resolved?.defs.length ?? 0) > 0;
    scope = scope.upper;
  }
  return true;
}
