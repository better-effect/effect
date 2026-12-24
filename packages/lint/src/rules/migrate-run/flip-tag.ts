import {
  isRecord,
  nodesOf,
  parentOf,
  pushChildNodes,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isTagKey, renameTagRead } from '../../kit/failure-provenance.ts';
import { listOf } from '../../kit/node-guards.ts';

const TAG_MATCHERS: ReadonlySet<string> = new Set(['toBe', 'toEqual', 'toStrictEqual']);

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function expectSubject(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  const args = call['arguments'];
  if (!isRecord(callee) || callee['type'] !== 'Identifier' || callee['name'] !== 'expect') {
    return undefined;
  }
  const first: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(first) ? first : undefined;
}

interface Expectation {
  readonly matcher: string;
  readonly subject: NodeRecord;
  readonly argument: unknown;
}

function expectationOf(call: NodeRecord): Expectation | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return undefined;
  }
  const matcher = nameOf(callee['property']);
  const subject = isRecord(callee['object']) ? expectSubject(callee['object']) : undefined;
  if (subject === undefined || matcher === undefined) return undefined;
  const args = call['arguments'];
  return { matcher, subject, argument: Array.isArray(args) ? args[0] : undefined };
}

function isTagAssertion(expectation: Expectation, name: string): boolean {
  const subject = expectation.subject;
  return (
    TAG_MATCHERS.has(expectation.matcher) &&
    subject['type'] === 'MemberExpression' &&
    nameOf(subject['object']) === name &&
    nameOf(subject['property']) === '_tag'
  );
}

function assertedTag(expectation: Expectation, name: string): string | undefined {
  if (expectation.matcher === 'toBeInstanceOf' && nameOf(expectation.subject) === name) {
    const className = nameOf(expectation.argument);
    if (className !== undefined) return className;
  }
  return isTagAssertion(expectation, name) ? stringTextOf(expectation.argument) : undefined;
}

function tagInStatement(scope: NodeRecord, name: string): string | undefined {
  const stack: NodeRecord[] = [scope];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    pushChildNodes(stack, current);
    const expectation = current['type'] === 'CallExpression' ? expectationOf(current) : undefined;
    const tag = expectation === undefined ? undefined : assertedTag(expectation, name);
    if (tag !== undefined) return tag;
  }
  return undefined;
}

interface FollowingStatements {
  readonly name: string;
  readonly statements: readonly NodeRecord[];
}

function statementsAfter(declarator: NodeRecord): FollowingStatements | undefined {
  const declaration = parentOf(declarator);
  const block = declaration === undefined ? undefined : parentOf(declaration);
  const name = nameOf(declarator['id']);
  const body = block?.['body'];
  if (name === undefined || declaration === undefined || !Array.isArray(body)) return undefined;
  const statements = nodesOf(body);
  return { name, statements: statements.slice(statements.indexOf(declaration) + 1) };
}

export function flippedFailureTag(declarator: NodeRecord): string | undefined {
  const following = statementsAfter(declarator);
  if (following === undefined) return undefined;
  for (const statement of following.statements) {
    const tag = tagInStatement(statement, following.name);
    if (tag !== undefined) return tag;
  }
  return undefined;
}

function tagReadOf(node: NodeRecord, name: string): NodeRecord | undefined {
  if (node['type'] !== 'MemberExpression' || nameOf(node['object']) !== name) return undefined;
  return isTagKey(node['property'], node['computed']) ? node : undefined;
}

export type TextEdit = readonly [number, number, string];

const OBJECT_MATCHERS: ReadonlySet<string> = new Set(['toMatchObject', 'toEqual', 'toStrictEqual']);

function expectedObject(argument: unknown): NodeRecord | undefined {
  if (!isRecord(argument)) return undefined;
  if (argument['type'] === 'ObjectExpression') return argument;
  const callee = argument['callee'];
  const args = argument['arguments'];
  if (
    argument['type'] === 'CallExpression' &&
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    nameOf(callee['object']) === 'expect' &&
    nameOf(callee['property']) === 'objectContaining' &&
    Array.isArray(args)
  ) {
    return expectedObject(listOf(args)[0]);
  }
  return undefined;
}

function havePropertyEdits(argument: NodeRecord, sourceText: string): readonly TextEdit[] {
  if (argument['type'] !== 'Literal' || argument['value'] !== '_tag') return [];
  const [start, end] = rangeOf(argument);
  return [[start, end, `${sourceText.charAt(start)}name${sourceText.charAt(start)}`]];
}

function tagKeyEdit(property: unknown, sourceText: string): TextEdit | undefined {
  if (!isRecord(property) || property['type'] !== 'Property') return undefined;
  const key = property['key'];
  if (!isRecord(key) || !isTagKey(key, property['computed'])) return undefined;
  const [start, end] = rangeOf(key);
  if (property['shorthand'] === true) return [start, end, `name: ${sourceText.slice(start, end)}`];
  const quote = property['computed'] === true ? sourceText.charAt(start) : '';
  return [start, end, `${quote}name${quote}`];
}

function tagKeyEdits(expected: NodeRecord | undefined, sourceText: string): readonly TextEdit[] {
  const properties = expected?.['properties'];
  if (!Array.isArray(properties)) return [];
  const edits: TextEdit[] = [];
  for (const property of listOf(properties)) {
    const edit = tagKeyEdit(property, sourceText);
    if (edit !== undefined) edits.push(edit);
  }
  return edits;
}

function expectationEdits(call: NodeRecord, name: string, sourceText: string): readonly TextEdit[] {
  const expectation = expectationOf(call);
  if (expectation === undefined || nameOf(expectation.subject) !== name) return [];
  const { matcher, argument } = expectation;
  if (!isRecord(argument)) return [];
  if (matcher === 'toHaveProperty') return havePropertyEdits(argument, sourceText);
  return tagKeyEdits(
    OBJECT_MATCHERS.has(matcher) ? expectedObject(argument) : undefined,
    sourceText,
  );
}

function tagEditsAt(node: NodeRecord, name: string, sourceText: string): readonly TextEdit[] {
  const read = tagReadOf(node, name);
  if (read !== undefined) {
    const property = read['property'];
    return [renameTagRead(sourceText, read, isRecord(property) ? property : read)];
  }
  return node['type'] === 'CallExpression' ? expectationEdits(node, name, sourceText) : [];
}

export function flippedTagEdits(declarator: NodeRecord, sourceText: string): readonly TextEdit[] {
  const following = statementsAfter(declarator);
  if (following === undefined) return [];
  const edits: TextEdit[] = [];
  const stack: NodeRecord[] = [...following.statements];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    pushChildNodes(stack, current);
    edits.push(...tagEditsAt(current, following.name, sourceText));
  }
  return edits;
}
