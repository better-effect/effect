import path from 'node:path';
import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import { globalNameOf } from './no-reflect-get.ts';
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

function isFreeze(callee: ESTree.Node, context: Context): boolean {
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property.name === 'freeze' &&
    globalNameOf(callee.object, context) === 'Object'
  );
}

function unfrozen(node: ESTree.Node, context: Context): ESTree.Node {
  if (node.type !== 'CallExpression' || !isFreeze(node.callee, context)) return node;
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

function isPattern(node: ESTree.Node): boolean {
  return node.type === 'Literal' && 'regex' in node;
}

function isModuleConst(node: ESTree.VariableDeclarator): boolean {
  const declaration = node.parent;
  if (declaration.type !== 'VariableDeclaration' || declaration.kind !== 'const') return false;
  if (declaration.declare === true) return false;
  const { parent } = declaration;
  const holder = parent.type === 'ExportNamedDeclaration' ? parent.parent : parent;
  return holder.type === 'Program';
}

function isCopy(shared: SharedConstant, name: string, copy: ESTree.Node): boolean {
  return (
    shared.value === valueOf(copy) &&
    (shared.isPattern ?? false) === isPattern(copy) &&
    (shared.copyNames?.test(name) ?? true)
  );
}

export const noConstantCopy: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a local copy of a time unit or a protocol word that has a shared home',
    },
    schema: [],
    messages: {
      copy: [
        '"{{name}}" copies {{shared}}: delete it and write import { {{shared}} } from \'{{specifier}}\'',
        'Guide: ai-sdlc/repository/knowledge/code.md',
      ].join('\n'),
    },
  },
  createOnce(context) {
    return {
      before(): boolean {
        const file = repoPathOf(context.filename);
        return !file.endsWith('.d.ts') && importableIn(file).length > 0;
      },
      VariableDeclarator(node): void {
        const { id, init } = node;
        if (id.type !== 'Identifier' || init === null || !isModuleConst(node)) return;
        const copy = unfrozen(init, context);
        const file = repoPathOf(context.filename);
        const shared = importableIn(file).find((entry) => isCopy(entry, id.name, copy));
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
