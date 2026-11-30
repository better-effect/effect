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

/** Type of a factory map held by a parameter that used to hold a layer: every entry is a `wire` factory (T-1312). */
export const FACTORY_MAP_TYPE = 'Record<string, (deps: never) => unknown>';

/** The identifier whose type annotation holds the type reference `ref`, or undefined. */
function annotatedIdentifier(ref: NodeRecord): NodeRecord | undefined {
  const annotation = parentOf(ref);
  if (annotation?.['type'] !== 'TSTypeAnnotation') return undefined;
  const param = parentOf(annotation);
  return param?.['type'] === 'Identifier' && param['typeAnnotation'] === annotation
    ? param
    : undefined;
}

/** True when the type reference `ref` is the annotation of a function parameter (with or without a default value). */
export function isParameterAnnotation(ref: NodeRecord): boolean {
  const param = annotatedIdentifier(ref);
  if (param === undefined) return false;
  const holder = parentOf(param);
  const owner = holder?.['type'] === 'AssignmentPattern' ? parentOf(holder) : holder;
  const fn = asFunction(owner);
  const params = fn?.['params'];
  return (
    Array.isArray(params) &&
    params.includes(holder?.['type'] === 'AssignmentPattern' ? holder : param)
  );
}
