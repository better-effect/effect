import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf, enclosingFunction } from './edits.ts';

export function asFunction(node: NodeRecord | undefined): NodeRecord | undefined {
  const type = node?.['type'];
  return type === 'ArrowFunctionExpression' ||
    type === 'FunctionExpression' ||
    type === 'FunctionDeclaration'
    ? node
    : undefined;
}

export function returnedExpression(fn: NodeRecord): unknown {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return body;
  const returns = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return returns.length === 1 ? returns[0]?.['argument'] : undefined;
}

export function bodyReplacement(
  source: string,
  call: NodeRecord,
  range: readonly [number, number],
  text: string,
): { readonly range: readonly [number, number]; readonly text: string } {
  const parent = parentOf(call);
  const isBody =
    parent !== undefined && parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call;
  const isStatement = parent?.['type'] === 'ExpressionStatement';
  if (!(isBody || isStatement) || !text.startsWith('{')) return { range, text };
  const wrapped = /\(\s*$/.test(source.slice(0, range[0])) && /^\s*\)/.test(source.slice(range[1]));
  return { range, text: wrapped ? text : `(${text})` };
}

export const FACTORY_MAP_TYPE = 'Record<string, (deps: never) => unknown>';

function annotatedIdentifier(ref: NodeRecord): NodeRecord | undefined {
  const annotation = parentOf(ref);
  if (annotation?.['type'] !== 'TSTypeAnnotation') return undefined;
  const param = parentOf(annotation);
  return param?.['type'] === 'Identifier' && param['typeAnnotation'] === annotation
    ? param
    : undefined;
}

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
