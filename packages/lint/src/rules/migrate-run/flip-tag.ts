import { childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isTagKey, renameTagRead } from '../../kit/failure-provenance.ts';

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

/** The parts of `expect(<subject>).<matcher>(<argument>, ...)`. */
interface Expectation {
  readonly matcher: string;
  readonly subject: NodeRecord;
  readonly argument: unknown;
}

/** The parts of an expectation call (dot-spelled matcher), or undefined for any other call. */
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

function stringLiteralValue(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

/** True for `expect(name._tag).toBe(..)` (or `toEqual` / `toStrictEqual`). */
function isTagAssertion(expectation: Expectation, name: string): boolean {
  const subject = expectation.subject;
  return (
    TAG_MATCHERS.has(expectation.matcher) &&
    subject['type'] === 'MemberExpression' &&
    nameOf(subject['object']) === name &&
    nameOf(subject['property']) === '_tag'
  );
}

/** Tag asserted by `expect(name).toBeInstanceOf(Class)` or `expect(name._tag).toBe('Tag')`. */
function assertedTag(expectation: Expectation, name: string): string | undefined {
  if (expectation.matcher === 'toBeInstanceOf' && nameOf(expectation.subject) === name) {
    const className = nameOf(expectation.argument);
    if (className !== undefined) return className;
  }
  return isTagAssertion(expectation, name) ? stringLiteralValue(expectation.argument) : undefined;
}

/** Tag asserted by `expect(name).toBeInstanceOf(Class)` or `expect(name._tag).toBe('Tag')` inside `scope`. */
function tagInStatement(scope: NodeRecord, name: string): string | undefined {
  const stack: NodeRecord[] = [scope];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    const expectation = current['type'] === 'CallExpression' ? expectationOf(current) : undefined;
    const tag = expectation === undefined ? undefined : assertedTag(expectation, name);
    if (tag !== undefined) return tag;
  }
  return undefined;
}

/** The variable `declarator` binds and the statements after its declaration in the same block. */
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
  const statements = body as readonly NodeRecord[];
  return { name, statements: statements.slice(statements.indexOf(declaration) + 1) };
}

/**
 * Failure tag for `const <name> = await ...flip...`: found in the statements after the declaration in the same
 * block, from a `toBeInstanceOf(Class)` or a `_tag` assertion on the variable. Undefined when none names one.
 */
export function flippedFailureTag(declarator: NodeRecord): string | undefined {
  const following = statementsAfter(declarator);
  if (following === undefined) return undefined;
  for (const statement of following.statements) {
    const tag = tagInStatement(statement, following.name);
    if (tag !== undefined) return tag;
  }
  return undefined;
}

/** The text of a template literal without placeholders (`` `_tag` ``), or undefined. */
function plainTemplateText(node: NodeRecord): string | undefined {
  const quasis = node['quasis'];
  if (node['type'] !== 'TemplateLiteral' || !Array.isArray(quasis) || quasis.length !== 1) {
    return undefined;
  }
  const value: unknown = isRecord(quasis[0]) ? quasis[0]['value'] : undefined;
  return isRecord(value) && typeof value['cooked'] === 'string' ? value['cooked'] : undefined;
}

/** True for a `_tag` key or member property: the plain, quoted or bracketed spelling, or a bracketed `` `_tag` `` template. */
function isFlipTagKey(key: unknown, computed: unknown): boolean {
  if (!isRecord(key)) return false;
  return isTagKey(key, computed) || (computed === true && plainTemplateText(key) === '_tag');
}

/** Property node of a `_tag` read of `name` (`name._tag`, `name?._tag`, `name['_tag']`, ``name[`_tag`]``), or undefined. */
function tagReadOf(node: NodeRecord, name: string): NodeRecord | undefined {
  if (node['type'] !== 'MemberExpression' || nameOf(node['object']) !== name) return undefined;
  return isFlipTagKey(node['property'], node['computed']) ? node : undefined;
}

/** Offsets and replacement text of one rewrite. */
export type TextEdit = readonly [number, number, string];

const OBJECT_MATCHERS: ReadonlySet<string> = new Set(['toMatchObject', 'toEqual', 'toStrictEqual']);

/** The object literal an object matcher compares against: the argument itself or the one inside `expect.objectContaining(..)`. */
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
    return expectedObject((args as readonly unknown[])[0]);
  }
  return undefined;
}

/** `toHaveProperty('_tag')`: the key string becomes `'name'`, in the same quotes. */
function havePropertyEdits(argument: NodeRecord, sourceText: string): readonly TextEdit[] {
  if (argument['type'] !== 'Literal' || argument['value'] !== '_tag') return [];
  const [start, end] = rangeOf(argument);
  return [[start, end, `${sourceText.charAt(start)}name${sourceText.charAt(start)}`]];
}

/**
 * Rewrite of the `_tag` key of `property` to the key `name`, or undefined for any other property. A bracketed
 * string or template keeps its brackets and quotes (`['name']`, `` [`name`] ``), so it never reads a variable
 * `name`; a shorthand keeps its value (`name: _tag`); a plain or quoted key becomes `name`.
 */
function tagKeyEdit(property: unknown, sourceText: string): TextEdit | undefined {
  if (!isRecord(property) || property['type'] !== 'Property') return undefined;
  const key = property['key'];
  if (!isRecord(key) || !isFlipTagKey(key, property['computed'])) return undefined;
  const [start, end] = rangeOf(key);
  if (property['shorthand'] === true) return [start, end, `name: ${sourceText.slice(start, end)}`];
  const quote = property['computed'] === true ? sourceText.charAt(start) : '';
  return [start, end, `${quote}name${quote}`];
}

/** Every top-level `_tag` key of `expected` becomes the key `name`. */
function tagKeyEdits(expected: NodeRecord | undefined, sourceText: string): readonly TextEdit[] {
  const properties = expected?.['properties'];
  if (!Array.isArray(properties)) return [];
  const edits: TextEdit[] = [];
  for (const property of properties as readonly unknown[]) {
    const edit = tagKeyEdit(property, sourceText);
    if (edit !== undefined) edits.push(edit);
  }
  return edits;
}

/** Edits for `expect(name).<matcher>(..)` when the expectation names the `_tag` key: top-level object key, or the first argument of `toHaveProperty`. */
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

/** Edits at one node: a `_tag` read of `name`, or the `_tag` keys of an expectation on it. */
function tagEditsAt(node: NodeRecord, name: string, sourceText: string): readonly TextEdit[] {
  const read = tagReadOf(node, name);
  if (read !== undefined) {
    const property = read['property'];
    return [renameTagRead(sourceText, read, isRecord(property) ? property : read)];
  }
  return node['type'] === 'CallExpression' ? expectationEdits(node, name, sourceText) : [];
}

/**
 * Rewrites of every `_tag` use of the variable bound by `declarator` in the statements after it in the same block,
 * at any nesting: member reads (dot, optional, string-key or template-key spelling) and the `_tag` key of an expectation on it
 * (`toMatchObject`, `toEqual`, `toStrictEqual`, `toHaveProperty`). The flipped value is a failure, which carries `name`.
 */
export function flippedTagEdits(declarator: NodeRecord, sourceText: string): readonly TextEdit[] {
  const following = statementsAfter(declarator);
  if (following === undefined) return [];
  const edits: TextEdit[] = [];
  const stack: NodeRecord[] = [...following.statements];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    edits.push(...tagEditsAt(current, following.name, sourceText));
  }
  return edits;
}
