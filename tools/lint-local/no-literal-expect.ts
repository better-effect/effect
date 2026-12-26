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
const SOFT_NAME = 'soft';
const SAME_VALUE_MATCHER = 'toBe';
const TEST_NAMES: readonly string[] = Object.freeze(['it', 'test']);
const COUNT_NAMES: readonly string[] = Object.freeze(['assertions', 'hasAssertions']);
const HELPER_NAME: Readonly<RegExp> = Object.freeze(/^(?:expect[A-Za-z\d]+|typeOnly)$/u);
const HELPER_BINDINGS: readonly string[] = Object.freeze(['FunctionName', 'ImportBinding']);
const CLOSED_BEFORE: Readonly<RegExp> = Object.freeze(/[;{]$/u);
const JOINS_LINE_BEFORE: Readonly<RegExp> = Object.freeze(/^[([`+\-/<]/u);

interface TestFrame {
  readonly test: ESTree.CallExpression;
  hasCheck: boolean;
}

interface LiteralExpect {
  readonly node: ESTree.CallExpression;
  readonly frame: TestFrame | undefined;
}

function bare(node: ESTree.Node): ESTree.Node {
  const target = unwrap(node);
  return target.type === 'TSNonNullExpression' ? bare(target.expression) : target;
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

function aliasedValue({ node, parent }: Definition, use: ESTree.Node): ESTree.Node | undefined {
  if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier') return undefined;
  if (parent?.type !== 'VariableDeclaration' || parent.kind !== 'const') return undefined;
  return node.init !== null && node.init.range[1] <= use.range[0] ? node.init : undefined;
}

function apiNameOf(context: Context, node: ESTree.Node): string | undefined {
  const target = bare(node);
  if (target.type === 'MemberExpression') {
    return apiNameOf(context, target.object) === NAMESPACE ? keyOf(target) : undefined;
  }
  if (target.type !== 'Identifier') return undefined;
  const definition = definitionOf(context, target, target.name);
  if (definition === undefined) return target.name;
  if (definition.type === 'ImportBinding') return importedName(definition);
  const value = aliasedValue(definition, target);
  return value === undefined ? undefined : apiNameOf(context, value);
}

function innerCallee(context: Context, node: ESTree.Node): ESTree.Node | undefined {
  if (node.type === 'MemberExpression') return node.object;
  if (node.type === 'CallExpression') return node.callee;
  if (node.type === 'TaggedTemplateExpression') return node.tag;
  if (node.type !== 'Identifier') return undefined;
  const definition = definitionOf(context, node, node.name);
  return definition === undefined ? undefined : aliasedValue(definition, node);
}

function isTestCallee(context: Context, node: ESTree.Node): boolean {
  const target = bare(node);
  if (TEST_NAMES.includes(apiNameOf(context, target) ?? '')) return true;
  const inner = innerCallee(context, target);
  return inner !== undefined && isTestCallee(context, inner);
}

function expectMember(context: Context, node: ESTree.Node): string | undefined {
  const target = bare(node);
  if (target.type !== 'MemberExpression') return undefined;
  return apiNameOf(context, target.object) === EXPECT_NAME ? keyOf(target) : undefined;
}

function isPlainExpect(context: Context, { callee }: ESTree.CallExpression): boolean {
  return apiNameOf(context, callee) === EXPECT_NAME;
}

function isExpectCall(context: Context, node: ESTree.CallExpression): boolean {
  return isPlainExpect(context, node) || expectMember(context, node.callee) === SOFT_NAME;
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

function isInHelper(node: ESTree.Node): boolean {
  let current: ESTree.Node | null = node.parent;
  while (current !== null) {
    if (isHelperFunction(current)) return true;
    current = current.parent;
  }
  return false;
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
  if (!isPlainExpect(context, node) || member.type !== 'MemberExpression') return undefined;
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
    const frames: TestFrame[] = [];
    const literals: LiteralExpect[] = [];
    let hasCount = false;

    function removable({ node, frame }: LiteralExpect): ESTree.ExpressionStatement | undefined {
      return frame?.hasCheck === true && !hasCount ? redundantLine(context, node) : undefined;
    }

    function rangeToRemove(
      line: ESTree.ExpressionStatement,
      lines: ReadonlySet<ESTree.Node>,
    ): [number, number] | undefined {
      const block = line.parent;
      if (block.type !== 'BlockStatement') return undefined;
      return block.body.some((other) => !lines.has(other)) ? safeRange(context, line) : undefined;
    }

    function visitExpect(node: ESTree.CallExpression, frame: TestFrame | undefined): void {
      if (!hasMatcher(node)) return;
      if (!isWritten(node.arguments[0])) {
        if (frame !== undefined) frame.hasCheck = true;
      } else if (frame !== undefined || isInHelper(node)) literals.push({ node, frame });
    }

    return {
      before(): void {
        frames.length = 0;
        literals.length = 0;
        hasCount = false;
      },
      CallExpression(node): void {
        if (COUNT_NAMES.includes(expectMember(context, node.callee) ?? '')) hasCount = true;
        const frame = frames.at(-1);
        if (isExpectCall(context, node)) visitExpect(node, frame);
        else if (isTestCallee(context, node.callee)) {
          frames.push({ test: node, hasCheck: false });
        } else if (frame !== undefined && isHelperCall(context, node)) {
          frame.hasCheck = true;
        }
      },
      'CallExpression:exit'(node): void {
        if (frames.at(-1)?.test === node) frames.pop();
      },
      'Program:exit'(): void {
        const lines = new Set<ESTree.Node>(literals.flatMap((found) => removable(found) ?? []));
        for (const found of literals) {
          const { node } = found;
          const line = removable(found);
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
