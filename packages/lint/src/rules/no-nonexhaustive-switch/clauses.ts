import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Indent used when the file gives no hint of its step. */
export const DEFAULT_INDENT_STEP = '  ';

/** Strips an optional-chain wrapper. */
function unchain(node: unknown): unknown {
  return isRecord(node) && node['type'] === 'ChainExpression' ? node['expression'] : node;
}

/** The key of a member access (`o.k`, `o['k']`), or undefined. */
function memberKey(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] === true) {
    return property['type'] === 'Literal' && typeof property['value'] === 'string'
      ? property['value']
      : undefined;
  }
  return property['type'] === 'Identifier' ? String(property['name']) : undefined;
}

/** The object of a discriminant `obj.key` whose key is listed, or undefined for any other discriminant. */
export function discriminantObject(
  discriminant: unknown,
  keys: readonly string[],
): NodeRecord | undefined {
  const member = unchain(discriminant);
  if (!isRecord(member) || member['type'] !== 'MemberExpression') return undefined;
  const key = memberKey(member);
  const object = member['object'];
  return key !== undefined && keys.includes(key) && isRecord(object) ? object : undefined;
}

/** True for identifiers, `this` and member chains of them (evaluating twice is harmless). */
export function isSideEffectFree(node: NodeRecord): boolean {
  if (node['type'] === 'Identifier' || node['type'] === 'ThisExpression') return true;
  if (node['type'] !== 'MemberExpression') return false;
  const property = node['property'];
  if (node['computed'] === true && !(isRecord(property) && property['type'] === 'Literal')) {
    return false;
  }
  const object = node['object'];
  return isRecord(object) && isSideEffectFree(object);
}

function lastOf(body: unknown): NodeRecord | undefined {
  if (!Array.isArray(body) || body.length === 0) return undefined;
  const last: unknown = body[body.length - 1];
  return isRecord(last) ? last : undefined;
}

/** The last statement of a clause, looking through nested `{ }` blocks. */
function lastStatement(clause: NodeRecord): NodeRecord | undefined {
  let last = lastOf(clause['consequent']);
  while (last !== undefined && last['type'] === 'BlockStatement') last = lastOf(last['body']);
  return last;
}

function isSatisfiesNever(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'TSSatisfiesExpression') return false;
  const annotation = node['typeAnnotation'];
  return isRecord(annotation) && annotation['type'] === 'TSNeverKeyword';
}

/** True when a `default` clause ends in `<x> satisfies never;`, `return <x> satisfies never;` or a throw. */
export function endsExhaustively(clause: NodeRecord): boolean {
  const last = lastStatement(clause);
  if (last === undefined) return false;
  if (last['type'] === 'ThrowStatement') return true;
  if (last['type'] === 'ExpressionStatement') return isSatisfiesNever(last['expression']);
  return last['type'] === 'ReturnStatement' && isSatisfiesNever(last['argument']);
}

const EXITS: ReadonlySet<string> = new Set([
  'ReturnStatement',
  'ThrowStatement',
  'BreakStatement',
  'ContinueStatement',
]);

/** True when a clause ends in an unconditional exit (so a new clause after it is not reached by fall-through). */
export function endsInExit(clause: NodeRecord): boolean {
  const last = lastStatement(clause);
  return last !== undefined && EXITS.has(String(last['type']));
}

function indentAt(source: string, offset: number): string {
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  const match = /^[ \t]*/.exec(source.slice(lineStart, offset));
  return match === null ? '' : match[0];
}

/** Text inserted after the last clause: a `default` that ends in `<object> satisfies never`. */
export function newClauseText(
  source: string,
  statement: NodeRecord,
  clauses: readonly NodeRecord[],
  objectText: string,
): string {
  const first = clauses[0];
  const clauseIndent = indentAt(source, first === undefined ? 0 : rangeOf(first)[0]);
  const outer = indentAt(source, rangeOf(statement)[0]);
  const step =
    clauseIndent.length > outer.length && clauseIndent.startsWith(outer)
      ? clauseIndent.slice(outer.length)
      : DEFAULT_INDENT_STEP;
  const eol = /\r?\n/.exec(source.slice(rangeOf(statement)[0]))?.[0] ?? '\n';
  return `${eol}${clauseIndent}default:${eol}${clauseIndent}${step}return ${objectText} satisfies never;`;
}
