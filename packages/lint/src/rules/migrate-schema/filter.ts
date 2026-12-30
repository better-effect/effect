import { childNodes, isRecord, nodesOf, rangeOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { childOf, listOf } from '../../kit/node-guards.ts';

const ARROW_AND_OPENING = Object.freeze(
  /=>(?:[\s(]|\/\*[^*]*\*+(?:[^*/][^*]*\*+)*\/|\/\/[^\n\r\u2028\u2029]*[\n\r\u2028\u2029])*$/u,
);

export interface FilterParts {
  readonly fn: string;
  readonly message: string;
}

function literalText(text: string, node: unknown): string | undefined {
  if (!isRecord(node) || stringTextOf(node) === undefined) return undefined;
  const [start, end] = rangeOf(node);
  return text.slice(start, end);
}

const SHORT_CIRCUIT = '||';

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
  if (body['type'] === 'LogicalExpression' && body['operator'] === SHORT_CIRCUIT) {
    return orCondition(text, body);
  }
  return body['type'] === 'ConditionalExpression' ? ternaryCondition(text, body) : undefined;
}

function isSynchronous(fn: NodeRecord): boolean {
  return fn['async'] !== true && fn['generator'] !== true;
}

export function fallbackFilterMessage(call: NodeRecord, throws: boolean): string {
  const fn = unwrapped(nodesOf(call['arguments'])[0]);
  if (fn !== undefined && !isSynchronous(fn)) return 'fallbackFilterAsyncOrGenerator';
  return throws ? 'fallbackFilterThrows' : 'fallbackFilter';
}

export function filterParts(text: string, fn: unknown): FilterParts | undefined {
  if (!isRecord(fn) || fn['type'] !== 'ArrowFunctionExpression' || !isSynchronous(fn))
    return undefined;
  const body = fn['body'];
  if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
  const parts = conditionAndMessage(text, body);
  if (parts === undefined) return undefined;
  if (parts.message.startsWith('`') && parts.message.includes('${')) return undefined;
  const [fnStart] = rangeOf(fn);
  const [bodyStart] = rangeOf(body);
  const [testStart, testEnd] = rangeOf(parts.test);
  const head = text.slice(fnStart, bodyStart).replace(ARROW_AND_OPENING, '=> ');
  return {
    fn: `${head}${text.slice(testStart, testEnd)}`,
    message: parts.message,
  };
}

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

function isMessage(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'TemplateLiteral') return true;
  if (node['type'] === 'Literal') return typeof node['value'] === 'string';
  return node['type'] === 'BinaryExpression' && node['operator'] === '+'
    ? isMessage(node['left']) || isMessage(node['right'])
    : false;
}

function isTrueOrMessage(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'Literal' && node['value'] === true) return true;
  if (isMessage(node)) return true;
  if (node['type'] === 'LogicalExpression' && node['operator'] === SHORT_CIRCUIT) {
    return isMessage(node['right']);
  }
  return (
    node['type'] === 'ConditionalExpression' &&
    isTrueOrMessage(node['consequent']) &&
    isTrueOrMessage(node['alternate'])
  );
}

function returnsOf(node: NodeRecord, found: NodeRecord[] = []): readonly NodeRecord[] {
  for (const child of childNodes(node)) {
    if (FUNCTION_TYPES.has(String(child['type']))) continue;
    if (child['type'] === 'ReturnStatement') found.push(child);
    returnsOf(child, found);
  }
  return found;
}

function everyResultIsProvable(body: NodeRecord): boolean {
  if (body['type'] !== 'BlockStatement') return isTrueOrMessage(body);
  const statements = nodesOf(body['body']);
  const last = statements.at(-1);
  return (
    last?.['type'] === 'ReturnStatement' &&
    returnsOf(body).every((statement) => isTrueOrMessage(statement['argument']))
  );
}

function typedFunction(text: string, fn: NodeRecord, type: string | undefined): string | undefined {
  const params = nodesOf(fn['params']);
  const [param] = params;
  if (params.length !== 1 || param === undefined) return undefined;
  const [start, end] = rangeOf(fn);
  if (param['typeAnnotation'] != null)
    return type === undefined ? undefined : text.slice(start, end);
  if (param['type'] !== 'Identifier' || type === undefined) return undefined;
  const [paramStart, paramEnd] = rangeOf(param);
  const parenthesised = text.slice(start, paramStart).includes('(');
  const typed = `${text.slice(paramStart, paramEnd)}: ${type}`;
  const open = parenthesised ? text.slice(start, paramStart) : '(';
  const close = parenthesised ? text.slice(paramEnd, end) : `)${text.slice(paramEnd, end)}`;
  return `${open}${typed}${close}`;
}

function typeArgumentText(text: string, call: NodeRecord): string | undefined {
  const holder = call['typeArguments'] ?? call['typeParameters'];
  const params = isRecord(holder) ? holder['params'] : undefined;
  const [only] = Array.isArray(params) ? listOf(params) : [];
  if (!Array.isArray(params) || params.length !== 1 || !isRecord(only)) return undefined;
  return text.slice(...rangeOf(only));
}

function freshName(wanted: string, fnText: string): string {
  const used = (name: string): boolean => new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(fnText);
  let name = wanted;
  for (let n = 2; used(name); n += 1) name = wanted + String(n);
  return name;
}

function isWrappable(fn: NodeRecord | undefined): fn is NodeRecord {
  if (
    fn === undefined ||
    !FUNCTION_TYPES.has(String(fn['type'])) ||
    fn['type'] === 'FunctionDeclaration'
  )
    return false;
  return isSynchronous(fn);
}

function wrapper(typed: string, fnText: string, type: string | undefined, indent: string): string {
  const ctx = freshName('ctx', fnText);
  const message = freshName('message', fnText);
  const field = message === 'message' ? 'message' : `message: ${message}`;
  return [
    `z.check${type === undefined ? '' : `<${type}>`}((${ctx}) => {`,
    `${indent}  const ${message} = (${typed})(${ctx}.value);`,
    `${indent}  if (typeof ${message} === 'string') {`,
    `${indent}    ${ctx}.issues.push({ code: 'custom', input: ${ctx}.value, ${field}, continue: true });`,
    `${indent}  }`,
    `${indent}})`,
  ].join('\n');
}

export function filterCheck(text: string, call: NodeRecord): string | undefined {
  const args = nodesOf(call['arguments']);
  const [fn] = args;
  if (args.length !== 1 || !isWrappable(fn)) return undefined;
  const body = childOf(fn, 'body');
  if (body === undefined || !everyResultIsProvable(body)) return undefined;
  const type = typeArgumentText(text, call);
  const typed = typedFunction(text, fn, type);
  if (typed === undefined) return undefined;
  const lineStart = text.lastIndexOf('\n', rangeOf(call)[0] - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
  return wrapper(typed, text.slice(...rangeOf(fn)), type, indent);
}
