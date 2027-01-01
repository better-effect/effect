import path from 'node:path';
import type { Context, CreateOnceRule, ESTree, Variable } from '@oxlint/plugins';
import { isNode } from './module-state-syntax.ts';
import { unwrapped } from './function-shape.ts';

type Scope = ReturnType<Context['sourceCode']['getScope']>;
type Definition = Variable['defs'][number];

const PROCESS_MODULE = 'node:process';
const CLI_TEST_PREFIX = 'ze-factory/apps/cli/test/';

function bare(node: ESTree.Node): ESTree.Node {
  const inner = unwrapped(node);
  if (isNode(inner)) {
    if (inner.type === 'ChainExpression') return bare(inner.expression);
    if (inner.type === 'TSNonNullExpression') return bare(inner.expression);
    return inner;
  }
  return node;
}

function staticName(node: ESTree.Node, computed: boolean): string | undefined {
  const target = bare(node);
  if (target.type === 'Identifier' && !computed) return target.name;
  if (target.type === 'Literal' && typeof target.value === 'string') return target.value;
  if (target.type === 'TemplateLiteral' && target.expressions.length === 0) {
    return target.quasis[0]?.value.cooked ?? undefined;
  }
  return undefined;
}

function inTestFile(cwd: string, filename: string): boolean {
  const relative = path.relative(cwd, path.resolve(cwd, filename)).replaceAll('\\', '/');
  if (relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) return false;
  const parts = relative.split('/');
  return (
    relative.endsWith('.spec.ts') ||
    (parts[0] === 'packages' && parts[2] === 'test' && parts.length > 3) ||
    (parts[0] === 'tools' && parts.includes('test', 1) && parts.at(-1) !== 'test')
  );
}

function referenceOf(identifier: ESTree.Node, scope: Scope) {
  let current: Scope | null = scope;
  while (current !== null) {
    const reference = current.references.find((candidate) => candidate.identifier === identifier);
    if (reference !== undefined) return reference;
    current = current.upper;
  }
  return undefined;
}

function definitionOf(identifier: ESTree.Node, scope: Scope): Definition | undefined {
  return referenceOf(identifier, scope)?.resolved?.defs.find(
    ({ type }) => type === 'ImportBinding',
  );
}

function importDeclaration(definition: Definition): ESTree.ImportDeclaration | undefined {
  const declaration = definition.parent;
  return declaration?.type === 'ImportDeclaration' ? declaration : undefined;
}

function namedImportMatches(definition: Definition, name: string): boolean {
  if (definition.node.type !== 'ImportSpecifier') return false;
  const declaration = importDeclaration(definition);
  const imported = importedAsName(definition.node.imported);
  return (
    declaration !== undefined &&
    declaration.importKind !== 'type' &&
    definition.node.importKind !== 'type' &&
    declaration.source.value === PROCESS_MODULE &&
    (imported === name || (name === 'process' && imported === 'default'))
  );
}

function positionalImportMatches(definition: Definition, name: string): boolean {
  const declaration = importDeclaration(definition);
  if (declaration === undefined || declaration.importKind === 'type') return false;
  if (declaration.source.value !== PROCESS_MODULE) return false;
  return (
    (name === 'process' && definition.node.type === 'ImportDefaultSpecifier') ||
    (name === 'namespace' && definition.node.type === 'ImportNamespaceSpecifier')
  );
}

function importedAs(identifier: ESTree.Node, scope: Scope, name: string): boolean {
  if (identifier.type !== 'Identifier') return false;
  const definition = definitionOf(identifier, scope);
  if (definition === undefined) return false;
  return definition.node.type === 'ImportSpecifier'
    ? namedImportMatches(definition, name)
    : positionalImportMatches(definition, name);
}

function importedAsName(node: ESTree.Node): string | undefined {
  if (node.type !== 'Identifier' && node.type !== 'Literal') return undefined;
  if (node.type === 'Identifier') return node.name;
  return typeof node.value === 'string' ? node.value : undefined;
}

function isGlobal(identifier: ESTree.Node, scope: Scope): boolean {
  if (identifier.type !== 'Identifier' || identifier.name !== 'process') return false;
  const reference = referenceOf(identifier, scope);
  if (reference?.resolved === null) return true;
  const resolved = reference?.resolved;
  return (
    resolved?.defs.every(
      ({ node }) =>
        node.type === 'TSTypeAliasDeclaration' || node.type === 'TSInterfaceDeclaration',
    ) ?? false
  );
}

function processEnvironment(node: ESTree.Node, context: Context): boolean {
  const target = bare(node);
  if (
    target.type !== 'MemberExpression' ||
    staticName(target.property, target.computed) !== 'env'
  ) {
    return false;
  }
  const owner = bare(target.object);
  if (owner.type !== 'Identifier') return false;
  const scope = context.sourceCode.getScope(owner);
  return (
    isGlobal(owner, scope) ||
    importedAs(owner, scope, 'process') ||
    importedAs(owner, scope, 'namespace')
  );
}

function rawEnvironment(node: ESTree.Node, context: Context): boolean {
  const target = bare(node);
  if (
    target.type === 'Identifier' &&
    importedAs(target, context.sourceCode.getScope(target), 'env')
  ) {
    return true;
  }
  return processEnvironment(target, context);
}

function hasGitKey(node: ESTree.ObjectExpression): boolean {
  return node.properties.some(
    (property) =>
      property.type === 'Property' &&
      (staticName(property.key, property.computed)?.startsWith('GIT_') ?? false),
  );
}

function runnerFile(filename: string): boolean {
  return filename.startsWith(CLI_TEST_PREFIX);
}

export const noRawGitEnv: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a git environment that keeps the GIT variables of the caller in a test file',
    },
    schema: [],
    messages: {
      rawGitEnv:
        'A raw environment spread keeps `GIT_*` variables that can point Git at the caller’s repository. Replace the spread with `...isolatedGitEnvironment(home)` using a test-owned home. The runner equivalent is `GIT_ENVIRONMENT` from `./support/git-fixture.ts`.',
      runnerGitEnv:
        'A raw environment spread keeps `GIT_*` variables that can point Git at the caller’s repository. Replace the spread with `...GIT_ENVIRONMENT` from `./support/git-fixture.ts`. The shared test helper is `isolatedGitEnvironment(home)`.',
    },
  },
  createOnce(context) {
    let messageId: 'runnerGitEnv' | 'rawGitEnv' | undefined;
    return {
      before(): void {
        messageId = undefined;
        const cwd = context.cwd;
        const filename = context.filename;
        if (!inTestFile(cwd, filename)) return;
        const relative = path.relative(cwd, path.resolve(cwd, filename)).replaceAll('\\', '/');
        messageId = runnerFile(relative) ? 'runnerGitEnv' : 'rawGitEnv';
      },
      ObjectExpression(node): void {
        if (messageId === undefined || !hasGitKey(node)) return;
        for (const property of node.properties) {
          if (property.type === 'SpreadElement' && rawEnvironment(property.argument, context)) {
            context.report({ node: property, messageId });
          }
        }
      },
    };
  },
};
