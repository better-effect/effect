import type { Context, CreateOnceRule, ESTree, Variable } from '@oxlint/plugins';
import { keyOf, unwrap } from './module-state-syntax.ts';

type Definition = Variable['defs'][number];

const PROBLEM =
  'This expect reads a value that the test itself writes, so it cannot fail when the product breaks.';
const GUIDE = 'Guide: ai-sdlc/responsibilities/red-review/check-the-failure.md';

export const LITERAL_EXPECT_TEXT: string = [
  PROBLEM,
  'Fix: give `expect` the result of the code under test.',
  '  expect(isRunID(text)).toBe(true);',
  GUIDE,
].join('\n');

export const REDUNDANT_EXPECT_TEXT: string = [
  PROBLEM,
  'Fix: remove this `expect` line. The test has another check.',
  GUIDE,
].join('\n');

const TEST_PACKAGE = '@rstest/core';
const NAMESPACE = '*';
const EXPECT_NAME = 'expect';
const SOFT_EXPECT_NAME = 'expect.soft';
const SAME_VALUE_MATCHER = 'toBe';
const TEST_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const COUNT_NAMES: readonly string[] = Object.freeze(['expect.assertions', 'expect.hasAssertions']);
const HELPER_NAME: Readonly<RegExp> = Object.freeze(/^(?:expect[A-Za-z\d]+|typeOnly)$/u);
const WRITTEN_ASSERT_FUNCTION_NAME: Readonly<RegExp> = Object.freeze(
  /^(?:expect[A-Za-z\d]*|typeOnly)$/u,
);
const HELPER_BINDINGS: readonly string[] = Object.freeze(['FunctionName', 'ImportBinding']);
const FUNCTION_TYPES: readonly string[] = Object.freeze([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);
const DEFERRED_RUN_TYPES: readonly string[] = Object.freeze([
  ...FUNCTION_TYPES,
  'AccessorProperty',
  'PropertyDefinition',
]);
const CLOSED_BEFORE: Readonly<RegExp> = Object.freeze(/[;{]$/u);
const JOINS_LINE_BEFORE: Readonly<RegExp> = Object.freeze(/^[([`+\-/<]/u);

function bare(node: ESTree.Node): ESTree.Node {
  const target = unwrap(node);
  if (
    target.type !== 'ChainExpression' &&
    target.type !== 'TSInstantiationExpression' &&
    target.type !== 'TSNonNullExpression'
  ) {
    return target;
  }
  return bare(target.expression);
}

function definitionOf(
  context: Context,
  identifier: ESTree.Node,
  name: string,
): Definition | undefined {
  let scope: Variable['scope'] | null = context.sourceCode.getScope(identifier);
  while (scope !== null) {
    const variable = scope.set.get(name);
    if (variable !== undefined) return variable.defs[0];
    scope = scope.upper;
  }
  return undefined;
}

function importedName({ node, parent }: Definition): string | undefined {
  if (parent?.type !== 'ImportDeclaration' || parent.source.value !== TEST_PACKAGE) {
    return undefined;
  }
  if (node.type === 'ImportNamespaceSpecifier') return NAMESPACE;
  if (node.type !== 'ImportSpecifier') return undefined;
  return node.imported.type === 'Identifier' ? node.imported.name : node.imported.value;
}

function constDeclarator({ node, parent }: Definition): ESTree.VariableDeclarator | undefined {
  if (node.type !== 'VariableDeclarator') return undefined;
  return parent?.type === 'VariableDeclaration' && parent.kind === 'const' ? node : undefined;
}

function staticString(node: ESTree.Node): string | undefined {
  const value = bare(node);
  if (value.type === 'Literal') return typeof value.value === 'string' ? value.value : undefined;
  if (value.type !== 'TemplateLiteral' || value.expressions.length > 0) return undefined;
  return value.quasis[0]?.value.cooked ?? undefined;
}

function staticKey({
  computed,
  key,
}: {
  readonly computed: boolean;
  readonly key: ESTree.Node;
}): string | undefined {
  if (!computed && key.type === 'Identifier') return key.name;
  return staticString(key);
}

function destructuredKeysTo(pattern: ESTree.Node, name: string): readonly string[] | undefined {
  if (pattern.type === 'Identifier') return pattern.name === name ? [] : undefined;
  if (pattern.type === 'AssignmentPattern') return destructuredKeysTo(pattern.left, name);
  if (pattern.type !== 'ObjectPattern') return undefined;
  for (const property of pattern.properties) {
    if (property.type !== 'Property') continue;
    const key = staticKey(property);
    const rest = destructuredKeysTo(property.value, name);
    if (key !== undefined && rest !== undefined) return [key, ...rest];
  }
  return undefined;
}

function memberName(owner: string | undefined, key: string | undefined): string | undefined {
  if (key === undefined) return undefined;
  if (owner === NAMESPACE) return key;
  return owner === EXPECT_NAME ? `${EXPECT_NAME}.${key}` : undefined;
}

function aliasName(
  context: Context,
  definition: Definition,
  name: string,
  seen: Set<ESTree.Node>,
): string | undefined {
  const declarator = constDeclarator(definition);
  if (declarator === undefined || declarator.init === null || seen.has(declarator)) {
    return undefined;
  }
  seen.add(declarator);
  const keys = destructuredKeysTo(declarator.id, name);
  if (keys === undefined) return undefined;
  let api = apiNameOf(context, declarator.init, seen);
  for (const key of keys) api = memberName(api, key);
  return api;
}

function apiNameOf(
  context: Context,
  node: ESTree.Node,
  seen: Set<ESTree.Node> = new Set(),
): string | undefined {
  const target = bare(node);
  if (target.type === 'MemberExpression') {
    const key = staticKey({ computed: target.computed, key: target.property });
    return memberName(apiNameOf(context, target.object, seen), key);
  }
  if (target.type !== 'Identifier') return undefined;
  const definition = definitionOf(context, target, target.name);
  if (definition === undefined) return target.name;
  if (definition.type === 'ImportBinding') return importedName(definition);
  return aliasName(context, definition, target.name, seen);
}

function innerCallee(
  context: Context,
  node: ESTree.Node,
  seen: Set<ESTree.Node>,
): ESTree.Node | undefined {
  if (node.type === 'MemberExpression') return node.object;
  if (node.type === 'CallExpression') return node.callee;
  if (node.type === 'TaggedTemplateExpression') return node.tag;
  if (node.type !== 'Identifier') return undefined;
  const definition = definitionOf(context, node, node.name);
  const declarator = definition === undefined ? undefined : constDeclarator(definition);
  if (declarator === undefined || declarator.init === null || seen.has(declarator)) {
    return undefined;
  }
  seen.add(declarator);
  return declarator.id.type === 'Identifier' ? declarator.init : undefined;
}

function isTestCallee(
  context: Context,
  node: ESTree.Node,
  seen: Set<ESTree.Node> = new Set(),
): boolean {
  const target = bare(node);
  if (TEST_NAMES.includes(apiNameOf(context, target) ?? '')) return true;
  const inner = innerCallee(context, target, seen);
  return inner !== undefined && isTestCallee(context, inner, seen);
}

function isExpectCall(context: Context, { callee }: ESTree.CallExpression): boolean {
  const name = apiNameOf(context, callee);
  return name === EXPECT_NAME || name === SOFT_EXPECT_NAME;
}

function isRecognized(callee: ESTree.Node): boolean {
  if (callee.type === 'MemberExpression') return !callee.computed && isRecognized(callee.object);
  return callee.type === 'Identifier' && WRITTEN_ASSERT_FUNCTION_NAME.test(callee.name);
}

function hasMatcher(node: ESTree.CallExpression): boolean {
  let current: ESTree.Node = node;
  while (current.parent.type === 'MemberExpression' && current.parent.object === current) {
    current = current.parent;
  }
  const { parent } = current;
  return current !== node && parent.type === 'CallExpression' && parent.callee === current;
}

function isHelperCall(context: Context, { callee }: ESTree.CallExpression): boolean {
  if (callee.type !== 'Identifier' || !HELPER_NAME.test(callee.name)) return false;
  const definition = definitionOf(context, callee, callee.name);
  if (definition === undefined || HELPER_BINDINGS.includes(definition.type)) return true;
  return definition.node.type === 'VariableDeclarator';
}

function isWritten(node: ESTree.Node | undefined): boolean {
  if (node === undefined) return false;
  const value = bare(node);
  if (value.type === 'TemplateLiteral') return value.expressions.length === 0;
  return value.type === 'Literal';
}

function isHelperFunction(node: ESTree.Node): boolean {
  if (node.type === 'FunctionDeclaration') return true;
  if (node.type === 'ArrowFunctionExpression') return node.parent.type !== 'CallExpression';
  return node.type === 'FunctionExpression' && node.parent.type === 'VariableDeclarator';
}

function isInTestOrHelper(context: Context, node: ESTree.Node): boolean {
  let current: ESTree.Node | null = node.parent;
  while (current !== null) {
    if (isHelperFunction(current)) return true;
    if (current.type === 'CallExpression' && isTestCallee(context, current.callee)) return true;
    current = current.parent;
  }
  return false;
}

function runningOwnerOf(node: ESTree.Node): ESTree.Node | undefined {
  let current: ESTree.Node | null = node.parent;
  while (current !== null && !DEFERRED_RUN_TYPES.includes(current.type)) current = current.parent;
  return current ?? undefined;
}

function isTestCallback(context: Context, node: ESTree.Node): boolean {
  const call = node.parent;
  if (call?.type !== 'CallExpression') return false;
  if (call.arguments.findLast((value) => FUNCTION_TYPES.includes(value.type)) !== node) {
    return false;
  }
  const isBuilder = call.parent.type === 'CallExpression' && call.parent.callee === call;
  return !isBuilder && isTestCallee(context, call.callee);
}

function isSameValue(left: readonly ESTree.Node[], right: readonly ESTree.Node[]): boolean {
  const [actual, expected] = [...left, ...right].map(bare);
  if (left.length !== 1 || right.length !== 1) return false;
  if (actual?.type !== 'Literal' || expected?.type !== 'Literal') return false;
  return !('regex' in actual) && actual.value === expected.value;
}

function redundantLine(
  context: Context,
  node: ESTree.CallExpression,
): ESTree.ExpressionStatement | undefined {
  const member = node.parent;
  if (node.callee.type !== 'Identifier' || node.optional) return undefined;
  if (apiNameOf(context, node.callee) !== EXPECT_NAME || member.type !== 'MemberExpression') {
    return undefined;
  }
  const call = member.parent;
  if (keyOf(member) !== SAME_VALUE_MATCHER || call.type !== 'CallExpression') return undefined;
  if (call.callee !== member || !isSameValue(node.arguments, call.arguments)) return undefined;
  return call.parent.type === 'ExpressionStatement' ? call.parent : undefined;
}

function hasComment({ sourceCode }: Context, line: ESTree.Node): boolean {
  return (
    sourceCode.getCommentsBefore(line).length > 0 || sourceCode.getCommentsInside(line).length > 0
  );
}

function safeRange(context: Context, line: ESTree.Node): [number, number] | undefined {
  if (hasComment(context, line)) return undefined;
  const { text } = context.sourceCode;
  const [start, end] = line.range;
  const before = text.slice(0, start).trimEnd();
  const after = text.slice(end);
  const isAlone = text.slice(before.length, start).includes('\n') && /^[^\S\n]*\n/u.test(after);
  const isJoined = !CLOSED_BEFORE.test(before) && JOINS_LINE_BEFORE.test(after.trimStart());
  return isAlone && !isJoined ? [before.length, end] : undefined;
}

export const noLiteralExpect: CreateOnceRule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: { description: 'Disallow an expect on a value that the test itself writes' },
    messages: { literal: LITERAL_EXPECT_TEXT, redundant: REDUNDANT_EXPECT_TEXT },
    schema: [],
  },
  createOnce(context) {
    const checkedByWrittenName = new Set<ESTree.Node>();
    const literals: ESTree.CallExpression[] = [];
    let hasCount = false;

    function removable(node: ESTree.CallExpression): ESTree.ExpressionStatement | undefined {
      const owner = runningOwnerOf(node);
      if (hasCount || owner === undefined || !checkedByWrittenName.has(owner)) return undefined;
      return isTestCallback(context, owner) ? redundantLine(context, node) : undefined;
    }

    function markCheck(node: ESTree.CallExpression): void {
      const owner = runningOwnerOf(node);
      if (owner !== undefined && isRecognized(node.callee)) checkedByWrittenName.add(owner);
    }

    function rangeToRemove(
      line: ESTree.ExpressionStatement,
      lines: ReadonlySet<ESTree.Node>,
    ): [number, number] | undefined {
      const block = line.parent;
      if (block.type !== 'BlockStatement') return undefined;
      return block.body.some((other) => !lines.has(other)) ? safeRange(context, line) : undefined;
    }

    function visitExpect(node: ESTree.CallExpression): void {
      if (!hasMatcher(node)) return;
      if (!isWritten(node.arguments[0])) markCheck(node);
      else if (isInTestOrHelper(context, node)) literals.push(node);
    }

    return {
      before(): void {
        checkedByWrittenName.clear();
        literals.length = 0;
        hasCount = false;
      },
      CallExpression(node): void {
        if (COUNT_NAMES.includes(apiNameOf(context, node.callee) ?? '')) hasCount = true;
        if (isExpectCall(context, node)) visitExpect(node);
        else if (isHelperCall(context, node)) markCheck(node);
      },
      'Program:exit'(): void {
        const lines = new Set<ESTree.Node>(literals.flatMap((node) => removable(node) ?? []));
        for (const node of literals) {
          const line = removable(node);
          const range = line === undefined ? undefined : rangeToRemove(line, lines);
          if (range === undefined) context.report({ node, messageId: 'literal' });
          else {
            context.report({
              node,
              messageId: 'redundant',
              fix: (fixer) => fixer.removeRange(range),
            });
          }
        }
      },
    };
  },
};
