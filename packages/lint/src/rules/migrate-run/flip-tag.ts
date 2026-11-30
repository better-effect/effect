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

/** Tag asserted by `expect(name).toBeInstanceOf(Class)` or `expect(name._tag).toBe('Tag')` inside `scope`. */
function tagInStatement(scope: NodeRecord, name: string): string | undefined {
  const stack: NodeRecord[] = [scope];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    if (current['type'] !== 'CallExpression') continue;
    const callee = current['callee'];
    if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
      continue;
    }
    const matcher = nameOf(callee['property']);
    const subject = isRecord(callee['object']) ? expectSubject(callee['object']) : undefined;
    const args = current['arguments'];
    const argument: unknown = Array.isArray(args) ? args[0] : undefined;
    if (subject === undefined || matcher === undefined) continue;
    if (matcher === 'toBeInstanceOf' && nameOf(subject) === name) {
      const className = nameOf(argument);
      if (className !== undefined) return className;
    }
    if (
      TAG_MATCHERS.has(matcher) &&
      subject['type'] === 'MemberExpression' &&
      nameOf(subject['object']) === name &&
      nameOf(subject['property']) === '_tag' &&
      isRecord(argument) &&
      argument['type'] === 'Literal' &&
      typeof argument['value'] === 'string'
    ) {
      return argument['value'];
    }
  }
  return undefined;
}

/**
 * Failure tag for `const <name> = await ...flip...`: found in the statements after the declaration in the same
 * block, from a `toBeInstanceOf(Class)` or a `_tag` assertion on the variable. Undefined when none names one.
 */
export function flippedFailureTag(declarator: NodeRecord): string | undefined {
  const id = declarator['id'];
  const declaration = parentOf(declarator);
  const block = declaration === undefined ? undefined : parentOf(declaration);
  const name = nameOf(id);
  const body = block?.['body'];
  if (name === undefined || declaration === undefined || !Array.isArray(body)) return undefined;
  const statements = body as readonly NodeRecord[];
  for (const statement of statements.slice(statements.indexOf(declaration) + 1)) {
    const tag = tagInStatement(statement, name);
    if (tag !== undefined) return tag;
  }
  return undefined;
}

/** Property node of a `_tag` read of `name` (`name._tag`, `name?._tag`, `name['_tag']`), or undefined. */
function tagReadOf(node: NodeRecord, name: string): NodeRecord | undefined {
  if (node['type'] !== 'MemberExpression' || nameOf(node['object']) !== name) return undefined;
  const property = node['property'];
  return isRecord(property) && isTagKey(property, node['computed']) ? node : undefined;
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

/** Edits for `expect(name).<matcher>(..)` when the expectation names the `_tag` key: top-level object key, or the first argument of `toHaveProperty`. */
function expectationEdits(call: NodeRecord, name: string, sourceText: string): readonly TextEdit[] {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return [];
  }
  const matcher = nameOf(callee['property']);
  const subject = isRecord(callee['object']) ? expectSubject(callee['object']) : undefined;
  const args = call['arguments'];
  const argument: unknown = Array.isArray(args) ? args[0] : undefined;
  if (matcher === undefined || nameOf(subject) !== name || !isRecord(argument)) return [];
  if (matcher === 'toHaveProperty') {
    if (argument['type'] !== 'Literal' || argument['value'] !== '_tag') return [];
    const [start, end] = rangeOf(argument);
    return [[start, end, `${sourceText.charAt(start)}name${sourceText.charAt(start)}`]];
  }
  const expected = OBJECT_MATCHERS.has(matcher) ? expectedObject(argument) : undefined;
  const properties = expected?.['properties'];
  if (!Array.isArray(properties)) return [];
  const edits: TextEdit[] = [];
  for (const property of properties as readonly unknown[]) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const key = property['key'];
    if (isRecord(key) && isTagKey(key, property['computed'])) {
      const [start, end] = rangeOf(key);
      edits.push([start, end, 'name']);
    }
  }
  return edits;
}

/**
 * Rewrites of every `_tag` use of the variable bound by `declarator` in the statements after it in the same block,
 * at any nesting: member reads (dot, optional or string-key spelling) and the `_tag` key of an expectation on it
 * (`toMatchObject`, `toEqual`, `toStrictEqual`, `toHaveProperty`). The flipped value is a failure, which carries `name`.
 */
export function flippedTagEdits(declarator: NodeRecord, sourceText: string): readonly TextEdit[] {
  const declaration = parentOf(declarator);
  const block = declaration === undefined ? undefined : parentOf(declaration);
  const name = nameOf(declarator['id']);
  const body = block?.['body'];
  if (name === undefined || declaration === undefined || !Array.isArray(body)) return [];
  const statements = body as readonly NodeRecord[];
  const edits: TextEdit[] = [];
  const stack: NodeRecord[] = statements.slice(statements.indexOf(declaration) + 1);
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    const read = tagReadOf(current, name);
    if (read !== undefined) {
      const property = read['property'];
      edits.push(renameTagRead(sourceText, read, isRecord(property) ? property : read));
    } else if (current['type'] === 'CallExpression') {
      edits.push(...expectationEdits(current, name, sourceText));
    }
  }
  return edits;
}
