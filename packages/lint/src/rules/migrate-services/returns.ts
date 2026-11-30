import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf, enclosingFunction } from './edits.ts';

/** `node` when it is a function (arrow, expression or declaration), else undefined. */
export function asFunction(node: NodeRecord | undefined): NodeRecord | undefined {
  const type = node?.['type'];
  return type === 'ArrowFunctionExpression' ||
    type === 'FunctionExpression' ||
    type === 'FunctionDeclaration'
    ? node
    : undefined;
}

/** The expression a function returns: an arrow's expression body, or the argument of the only `return` of a block body. */
export function returnedExpression(fn: NodeRecord): unknown {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return body;
  const returns = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return returns.length === 1 ? returns[0]?.['argument'] : undefined;
}

/**
 * Replacement of `call` (at `range`) by `text`. A text that is an object literal and stands for the expression body of
 * an arrow function is wrapped in parentheses, unless the source already has them; otherwise it would read as a block.
 */
export function bodyReplacement(
  source: string,
  call: NodeRecord,
  range: readonly [number, number],
  text: string,
): { readonly range: readonly [number, number]; readonly text: string } {
  const parent = parentOf(call);
  const isBody =
    parent !== undefined && parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call;
  if (!isBody || !text.startsWith('{')) return { range, text };
  const wrapped = /\(\s*$/.test(source.slice(0, range[0])) && /^\s*\)/.test(source.slice(range[1]));
  return { range, text: wrapped ? text : `(${text})` };
}
