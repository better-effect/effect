import path from 'node:path';
import type { CreateOnceRule, ESTree } from '@oxlint/plugins';
import { SHARED_CONSTANTS } from './shared-constants.ts';
import type { SharedConstant } from './shared-constants.ts';

const FACTORY_FOLDER = '/ze-factory/';
const SOURCE_FOLDER = '/src/';

function repoPathOf(filename: string): string {
  const file = filename.replaceAll('\\', '/');
  const at = file.lastIndexOf(FACTORY_FOLDER);
  return at === -1 ? file : file.slice(at + 1);
}

function importableIn(file: string): readonly SharedConstant[] {
  return SHARED_CONSTANTS.filter(
    ({ folders, home }) => home !== file && folders.some((folder) => file.startsWith(folder)),
  );
}

function specifierOf(shared: SharedConstant, file: string): string {
  const { home, source } = shared;
  const own = home.slice(0, home.indexOf(SOURCE_FOLDER) + SOURCE_FOLDER.length);
  if (!file.startsWith(own)) return source;
  const relative = path.posix.relative(path.posix.dirname(file), home);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function isNamed(node: ESTree.Node, name: string): boolean {
  return node.type === 'Identifier' && node.name === name;
}

function isFreeze(callee: ESTree.Node): boolean {
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    isNamed(callee.object, 'Object') &&
    isNamed(callee.property, 'freeze')
  );
}

function unfrozen(node: ESTree.Node): ESTree.Node {
  if (node.type !== 'CallExpression' || !isFreeze(node.callee)) return node;
  const [argument, ...rest] = node.arguments;
  return argument === undefined || rest.length > 0 ? node : argument;
}

function productOf(node: ESTree.Node): number | undefined {
  if (node.type === 'Literal') return typeof node.value === 'number' ? node.value : undefined;
  if (node.type !== 'BinaryExpression' || node.operator !== '*') return undefined;
  const left = productOf(node.left);
  const right = productOf(node.right);
  return left === undefined || right === undefined ? undefined : left * right;
}

function valueOf(node: ESTree.Node): number | string | undefined {
  if (node.type !== 'Literal') return productOf(node);
  if ('regex' in node) return `/${node.regex.pattern}/${node.regex.flags}`;
  return typeof node.value === 'string' ? node.value : productOf(node);
}

function isModuleConst(node: ESTree.VariableDeclarator): boolean {
  const declaration = node.parent;
  if (declaration.type !== 'VariableDeclaration' || declaration.kind !== 'const') return false;
  const holder = declaration.parent;
  return holder.type === 'Program' || holder.type === 'ExportNamedDeclaration';
}

function isCopy(shared: SharedConstant, name: string, value: number | string): boolean {
  return shared.value === value && (shared.copyNames?.test(name) ?? true);
}

export const noConstantCopy: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a local copy of a time unit or a protocol word that has a shared home',
    },
    schema: [],
    messages: {
      copy: '"{{name}}" copies {{shared}}: delete it and write import { {{shared}} } from \'{{specifier}}\'',
    },
  },
  createOnce(context) {
    return {
      before(): boolean {
        return importableIn(repoPathOf(context.filename)).length > 0;
      },
      VariableDeclarator(node): void {
        const { id, init } = node;
        if (id.type !== 'Identifier' || init === null || !isModuleConst(node)) return;
        const value = valueOf(unfrozen(init));
        if (value === undefined) return;
        const file = repoPathOf(context.filename);
        const shared = importableIn(file).find((entry) => isCopy(entry, id.name, value));
        if (shared === undefined) return;
        context.report({
          node: id,
          messageId: 'copy',
          data: {
            name: id.name,
            shared: shared.name,
            specifier: specifierOf(shared, file),
          },
        });
      },
    };
  },
};
