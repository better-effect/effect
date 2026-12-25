import { entityPath, identifierName, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

function singleExpression(fn: NodeRecord): NodeRecord | undefined {
  const body = fn['body'];
  if (!isRecord(body)) return undefined;
  if (body['type'] !== 'BlockStatement') return body;
  const [only, ...others] = nodesOf(body['body']);
  if (only === undefined || others.length > 0) return undefined;
  const expression = only['type'] === 'ReturnStatement' ? only['argument'] : only['expression'];
  const isStatement = only['type'] === 'ReturnStatement' || only['type'] === 'ExpressionStatement';
  return isStatement && isRecord(expression) ? expression : undefined;
}

function callOf(expression: NodeRecord): NodeRecord | undefined {
  if (expression['type'] === 'AwaitExpression' && isRecord(expression['argument'])) {
    return callOf(expression['argument']);
  }
  return expression['type'] === 'CallExpression' ? expression : undefined;
}

function parameterName(param: NodeRecord): string | undefined {
  if (param['type'] === 'Identifier') return String(param['name']);
  const rest = param['type'] === 'RestElement' ? identifierName(param['argument']) : undefined;
  return rest === undefined ? undefined : `...${rest}`;
}

function argumentName(argument: NodeRecord): string | undefined {
  if (argument['type'] === 'Identifier') return String(argument['name']);
  const rest =
    argument['type'] === 'SpreadElement' ? identifierName(argument['argument']) : undefined;
  return rest === undefined ? undefined : `...${rest}`;
}

function passesOn(fn: NodeRecord, call: NodeRecord): boolean {
  const params = nodesOf(fn['params']).map(parameterName);
  const args = nodesOf(call['arguments']).map(argumentName);
  return (
    params.length === args.length &&
    params.every((name, index) => name !== undefined && name === args[index])
  );
}

export function wrappedCallee(
  fn: NodeRecord,
  isDoor: (callee: unknown) => boolean,
): string | undefined {
  const expression = singleExpression(fn);
  const call = expression === undefined ? undefined : callOf(expression);
  if (call === undefined || isDoor(call['callee']) || !passesOn(fn, call)) return undefined;
  return entityPath(call['callee']);
}
