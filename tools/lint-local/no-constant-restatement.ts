import path from 'node:path';
import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

type PublicExports = ReadonlyMap<string, readonly unknown[]>;

interface Imported {
  readonly name: string;
  readonly local: string;
  readonly target: string | undefined;
}

const CONSTANT_NAME = /^[A-Z][A-Z0-9_]+$/;

const PACKAGE_PREFIX = '@better-effect/';

const MATCHERS: ReadonlySet<string> = new Set(['toBe', 'toEqual', 'toStrictEqual']);

const SIGNS: ReadonlySet<string> = new Set(['-', '+']);

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function publicExportsIn(option: unknown): PublicExports {
  const record = fieldOf(option, 'publicExports');
  if (typeof record !== 'object' || record === null) return new Map();
  return new Map(
    Object.entries(record).map(([file, names]: readonly [string, unknown]) => [
      file,
      Array.isArray(names) ? names : [],
    ]),
  );
}

function isPublic({ name, target }: Imported, publicExports: PublicExports): boolean {
  const anyFile = target === undefined || target.endsWith('/index.ts');
  return [...publicExports].some(
    ([file, names]) => (anyFile || `/${target}`.endsWith(`/${file}`)) && names.includes(name),
  );
}

function isOwnTestCode(target: string | undefined, filename: string): boolean {
  const segments = filename.split('/');
  const folder = segments.lastIndexOf('test');
  if (target === undefined || folder < 0) return false;
  return target.startsWith(`${segments.slice(0, folder + 1).join('/')}/`);
}

function importsOf(statement: ESTree.ImportDeclaration, filename: string): readonly Imported[] {
  const source = statement.source.value;
  const relative = source.startsWith('.');
  if (!relative && !source.startsWith(PACKAGE_PREFIX)) return [];
  const target = relative ? path.posix.join(path.posix.dirname(filename), source) : undefined;
  if (isOwnTestCode(target, filename)) return [];
  return statement.specifiers.flatMap((specifier) => {
    if (specifier.type !== 'ImportSpecifier') return [];
    const { imported, local } = specifier;
    const name = imported.type === 'Identifier' ? imported.name : imported.value;
    return CONSTANT_NAME.test(name) ? [{ name, local: local.name, target }] : [];
  });
}

function internalConstants(
  program: ESTree.Program,
  filename: string,
  publicExports: PublicExports,
): ReadonlyMap<string, string> {
  const found = program.body.flatMap((statement) =>
    statement.type === 'ImportDeclaration' ? importsOf(statement, filename) : [],
  );
  return new Map(
    found
      .filter((imported) => !isPublic(imported, publicExports))
      .map(({ local, name }) => [local, name]),
  );
}

function isWritten(node: ESTree.Node): boolean {
  switch (node.type) {
    case 'Literal':
      return true;
    case 'UnaryExpression':
      return SIGNS.has(node.operator) && node.argument.type === 'Literal';
    case 'TemplateLiteral':
      return node.expressions.length === 0;
    case 'ArrayExpression':
      return node.elements.every((element) => element !== null && isWritten(element));
    case 'ObjectExpression':
      return node.properties.every(
        (property) =>
          property.type === 'Property' && !property.computed && isWritten(property.value),
      );
    default:
      return false;
  }
}

function expectedSubject(node: ESTree.Node): string | undefined {
  if (node.type !== 'CallExpression') return undefined;
  const { callee } = node;
  const [subject] = node.arguments;
  if (callee.type !== 'Identifier' || callee.name !== 'expect') return undefined;
  return subject?.type === 'Identifier' ? subject.name : undefined;
}

function matchedSubject(node: ESTree.Node): string | undefined {
  if (node.type !== 'CallExpression') return undefined;
  const { callee } = node;
  const [expected, ...rest] = node.arguments;
  if (callee.type !== 'MemberExpression' || callee.computed) return undefined;
  if (!MATCHERS.has(callee.property.name)) return undefined;
  if (expected === undefined || rest.length > 0 || !isWritten(expected)) return undefined;
  return expectedSubject(callee.object);
}

function checksOf(node: ESTree.CallExpression): readonly (ESTree.Node | undefined)[] {
  const [, callback] = node.arguments;
  if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') {
    return [];
  }
  const { body } = callback;
  if (body === null) return [];
  if (body.type !== 'BlockStatement') return [body];
  return body.body.map((statement) =>
    statement.type === 'ExpressionStatement' ? statement.expression : undefined,
  );
}

function restatedNames(
  node: ESTree.CallExpression,
  constants: ReadonlyMap<string, string>,
): readonly string[] {
  const names = checksOf(node).map((check) => {
    const subject = check === undefined ? undefined : matchedSubject(check);
    return subject === undefined ? undefined : constants.get(subject);
  });
  const restated = names.filter((name) => name !== undefined);
  return restated.length === names.length ? [...new Set(restated)] : [];
}

export const noConstantRestatement: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a test that only repeats the value of an internal constant',
    },
    schema: [
      {
        type: 'object',
        properties: {
          publicExports: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      restated: [
        'This test only repeats the value of {{names}}. It fails on each change of the value and checks no behaviour.',
        'Fix: test what the value does, or delete the test.',
        'Guide: ai-sdlc/repository/knowledge/code.md',
      ].join('\n'),
    },
  },
  createOnce(context) {
    let constants: ReadonlyMap<string, string> = new Map();
    return {
      before(): boolean {
        return context.filename.endsWith('.spec.ts');
      },
      Program(node): void {
        constants = internalConstants(
          node,
          context.filename.replaceAll('\\', '/'),
          publicExportsIn(context.options[0]),
        );
      },
      CallExpression(node): void {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'it') return;
        const names = restatedNames(node, constants);
        if (names.length === 0) return;
        context.report({ node, messageId: 'restated', data: { names: names.join(', ') } });
      },
    };
  },
};
