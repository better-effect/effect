import type { ESTree } from '@oxlint/plugins';
import { TRANSPARENT_WRAPPERS, unwrap } from './module-state-syntax.ts';

export const ERROR_FACTORY = 'NamedError';

export const ERROR_FACTORY_SOURCES: readonly string[] = Object.freeze([
  '@better-effect/core',
  '@better-effect/kernel',
  './named-error.ts',
]);

export const KERNEL_ERROR_FACTORY_FILE = 'packages/kernel/src/named-error.ts';

function isErrorFactorySpecifier(specifier: ESTree.ImportDeclarationSpecifier): boolean {
  return (
    specifier.type === 'ImportSpecifier' &&
    specifier.importKind !== 'type' &&
    specifier.imported.type === 'Identifier' &&
    specifier.imported.name === ERROR_FACTORY &&
    specifier.local.name === ERROR_FACTORY
  );
}

export function importsErrorFactory(statement: ESTree.Node): boolean {
  return (
    statement.type === 'ImportDeclaration' &&
    statement.importKind !== 'type' &&
    ERROR_FACTORY_SOURCES.includes(statement.source.value) &&
    statement.specifiers.some(isErrorFactorySpecifier)
  );
}

export function declaresErrorFactory(statement: ESTree.Node, filename: string): boolean {
  return (
    statement.type === 'FunctionDeclaration' &&
    statement.id?.name === ERROR_FACTORY &&
    (filename === KERNEL_ERROR_FACTORY_FILE || filename.endsWith(`/${KERNEL_ERROR_FACTORY_FILE}`))
  );
}

function declaratorOf(node: ESTree.Node): boolean {
  let parent: ESTree.Node | null = node.parent;
  while (parent !== null && TRANSPARENT_WRAPPERS.includes(parent.type)) parent = parent.parent;
  return parent?.type === 'VariableDeclarator';
}

export function isErrorBaseCall(node: ESTree.CallExpression): boolean {
  const callee = unwrap(node.callee);
  const [argument, ...rest] = node.arguments;
  return (
    callee.type === 'Identifier' &&
    callee.name === ERROR_FACTORY &&
    rest.length === 0 &&
    argument?.type === 'Literal' &&
    typeof argument.value === 'string' &&
    declaratorOf(node)
  );
}
