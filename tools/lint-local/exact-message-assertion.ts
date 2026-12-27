import type { CreateOnceRule, ESTree } from '@oxlint/plugins';

export const EXACT_MESSAGE_TEXT: string = [
  'Assert the whole message. A partial match also passes for a wrong message.',
  'Fix: use toBe with the full text.',
  "  expect(error.message).toBe('Unknown option --polish. Use: check [--fix [--yes]]');",
  'Guide: ai-sdlc/responsibilities/red-review/check-the-failure.md',
].join('\n');

const SPEC_SUFFIX = '.spec.ts';
const PARTIAL_MATCHERS: readonly string[] = Object.freeze(['toContain', 'toMatch']);
const MESSAGE_MEMBERS: readonly string[] = Object.freeze(['message']);
const TEXT_MEMBERS: readonly string[] = Object.freeze([...MESSAGE_MEMBERS, 'goal']);
const LINE_READERS: readonly string[] = Object.freeze(['at', 'join']);

function unwrapChain(node: ESTree.Node): ESTree.Node {
  return node.type === 'ChainExpression' ? node.expression : node;
}

function memberName(node: ESTree.MemberExpression): unknown {
  const { property } = node;
  if (node.computed) return property.type === 'Literal' ? property.value : undefined;
  return property.type === 'Identifier' ? property.name : undefined;
}

function isMemberNamed(node: ESTree.Node, names: readonly string[]): boolean {
  const target = unwrapChain(node);
  if (target.type !== 'MemberExpression') return false;
  const name = memberName(target);
  return typeof name === 'string' && names.includes(name);
}

function messageLines(node: ESTree.Node): ESTree.Node | undefined {
  const target = unwrapChain(node);
  if (target.type === 'MemberExpression') {
    return typeof memberName(target) === 'number' ? target.object : undefined;
  }
  if (target.type !== 'CallExpression') return undefined;
  const callee = unwrapChain(target.callee);
  if (callee.type !== 'MemberExpression') return undefined;
  return isMemberNamed(callee, LINE_READERS) ? callee.object : undefined;
}

function isMessageRead(node: ESTree.Node): boolean {
  if (isMemberNamed(node, TEXT_MEMBERS)) return true;
  const lines = messageLines(node);
  return lines !== undefined && isMemberNamed(lines, MESSAGE_MEMBERS);
}

function expectSubject(object: ESTree.Node): ESTree.Node | undefined {
  if (object.type !== 'CallExpression') return undefined;
  const { callee } = object;
  const [only, ...rest] = object.arguments;
  if (callee.type !== 'Identifier' || callee.name !== 'expect') return undefined;
  if (only === undefined || only.type === 'SpreadElement' || rest.length > 0) return undefined;
  return only;
}

function isRegex(node: ESTree.Node): node is ESTree.RegExpLiteral {
  return node.type === 'Literal' && 'regex' in node && Boolean(node.regex);
}

function endsWithAnchor(pattern: string): boolean {
  if (!pattern.endsWith('$')) return false;
  const trailing = /\\*$/u.exec(pattern.slice(0, -1))?.[0].length ?? 0;
  return trailing % 2 === 0;
}

function hasTopLevelAlternation(pattern: string): boolean {
  let depth = 0;
  let inClass = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern.charAt(index);
    if (char === '\\') index += 1;
    else if (inClass) inClass = char !== ']';
    else if (char === '[') inClass = true;
    else if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === '|' && depth === 0) return true;
  }
  return false;
}

function isWholeMatch(pattern: string, flags: string): boolean {
  return (
    pattern.startsWith('^') &&
    endsWithAnchor(pattern) &&
    !flags.includes('m') &&
    !hasTopLevelAlternation(pattern)
  );
}

function isPlainText(node: ESTree.Node): boolean {
  if (node.type === 'Literal') return typeof node.value === 'string';
  return node.type === 'TemplateLiteral' && node.expressions.length === 0;
}

function isPartial(matcher: string, expected: ESTree.Node): boolean {
  if (matcher === 'toContain') return isPlainText(expected);
  if (expected.type === 'Literal' && typeof expected.value === 'string') return true;
  return isRegex(expected) && !isWholeMatch(expected.regex.pattern, expected.regex.flags);
}

export const exactMessageAssertion: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow spec assertions that match only a part of an error message' },
    messages: { partial: EXACT_MESSAGE_TEXT },
    schema: [],
  },
  createOnce(context) {
    return {
      before(): boolean {
        return context.filename.endsWith(SPEC_SUFFIX);
      },
      CallExpression(node): void {
        const { callee } = node;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        if (callee.property.type !== 'Identifier') return;
        const matcher = callee.property.name;
        if (!PARTIAL_MATCHERS.includes(matcher)) return;
        const subject = expectSubject(callee.object);
        if (subject === undefined || !isMessageRead(subject)) return;
        const [expected] = node.arguments;
        if (expected === undefined || expected.type === 'SpreadElement') return;
        if (!isPartial(matcher, expected)) return;
        context.report({ node, messageId: 'partial' });
      },
    };
  },
};
