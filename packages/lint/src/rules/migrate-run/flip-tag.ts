import { childNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isTagKey } from '../../kit/failure-provenance.ts';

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

/**
 * Every `_tag` read of the variable bound by `declarator` in the statements after it in the same block, at any
 * nesting. The flipped value is a failure, which carries `name`, so each read is rewritten to `name`.
 */
export function flippedTagReads(declarator: NodeRecord): readonly NodeRecord[] {
  const declaration = parentOf(declarator);
  const block = declaration === undefined ? undefined : parentOf(declaration);
  const name = nameOf(declarator['id']);
  const body = block?.['body'];
  if (name === undefined || declaration === undefined || !Array.isArray(body)) return [];
  const statements = body as readonly NodeRecord[];
  const reads: NodeRecord[] = [];
  const stack: NodeRecord[] = statements.slice(statements.indexOf(declaration) + 1);
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    const read = tagReadOf(current, name);
    if (read !== undefined) reads.push(read);
  }
  return reads;
}
