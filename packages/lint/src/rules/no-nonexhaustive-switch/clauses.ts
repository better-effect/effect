import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

export const DEFAULT_INDENT_STEP = '  ';

function unchain(node: unknown): unknown {
  return isRecord(node) && node['type'] === 'ChainExpression' ? node['expression'] : node;
}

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

export function endsInExit(clause: NodeRecord): boolean {
  const last = lastStatement(clause);
  return last !== undefined && EXITS.has(String(last['type']));
}

function indentAt(source: string, offset: number): string {
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  const match = /^[ \t]*/.exec(source.slice(lineStart, offset));
  return match === null ? '' : match[0];
}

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
