import { isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { literalText } from './model.ts';

/** A `makeFilter` call that maps onto `z.refine`: the rewritten function text and the message literal. */
export interface FilterParts {
  readonly fn: string;
  readonly message: string;
}

interface Condition {
  readonly test: NodeRecord;
  readonly message: string;
}

function orCondition(text: string, body: NodeRecord): Condition | undefined {
  const message = literalText(text, body['right']);
  return isRecord(body['left']) && message !== undefined
    ? { test: body['left'], message }
    : undefined;
}

function ternaryCondition(text: string, body: NodeRecord): Condition | undefined {
  const consequent = body['consequent'];
  const isTrue =
    isRecord(consequent) && consequent['type'] === 'Literal' && consequent['value'] === true;
  const message = literalText(text, body['alternate']);
  return isTrue && message !== undefined && isRecord(body['test'])
    ? { test: body['test'], message }
    : undefined;
}

function conditionAndMessage(text: string, body: NodeRecord): Condition | undefined {
  if (body['type'] === 'LogicalExpression' && body['operator'] === '||') {
    return orCondition(text, body);
  }
  return body['type'] === 'ConditionalExpression' ? ternaryCondition(text, body) : undefined;
}

/** Reads `(params) => test || 'message'` or `(params) => (test ? true : 'message')`; undefined for any other function. */
export function filterParts(text: string, fn: unknown): FilterParts | undefined {
  if (!isRecord(fn) || fn['type'] !== 'ArrowFunctionExpression') return undefined;
  const body = fn['body'];
  if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
  const parts = conditionAndMessage(text, body);
  if (parts === undefined) return undefined;
  // A message with substitutions can read the filter's own parameters; it would move out of their scope.
  if (parts.message.startsWith('`') && parts.message.includes('${')) return undefined;
  const [fnStart] = rangeOf(fn);
  const [bodyStart] = rangeOf(body);
  const [testStart, testEnd] = rangeOf(parts.test);
  const head = text.slice(fnStart, bodyStart).replace(/\(\s*$/, '');
  return { fn: `${head}${text.slice(testStart, testEnd)}`, message: parts.message };
}
