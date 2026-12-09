import { listOf } from '../../kit/node-guards.ts';
import { childNodes, isRecord, rangeOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** A `makeFilter` call that maps onto `z.refine`: the rewritten function text and the message literal. */
export interface FilterParts {
  readonly fn: string;
  readonly message: string;
}

/** Source text of a message that holds no substitution (a string literal), else undefined: it can move into `error`. */
function literalText(text: string, node: unknown): string | undefined {
  if (!isRecord(node) || stringTextOf(node) === undefined) return undefined;
  const [start, end] = rangeOf(node);
  return text.slice(start, end);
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
const SHORT_CIRCUIT = '||';

/** A string literal, a template literal, or a `+` with such an operand (a string whatever the other side is). */
function isMessage(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'TemplateLiteral') return true;
  if (node['type'] === 'Literal') return typeof node['value'] === 'string';
  return node['type'] === 'BinaryExpression' && node['operator'] === '+'
    ? isMessage(node['left']) || isMessage(node['right'])
    : false;
}

/**
 * True when every value of the expression is `true` or a message: `true`, a message, `test || message` or a
 * conditional of such results. The test of `||` is taken as a boolean, as the single-expression form already does.
 */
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

/** Every `return` of the body, not looking into nested functions. */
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
  const statements = body['body'] as readonly NodeRecord[];
  const last = statements[statements.length - 1];
  return (
    last !== undefined &&
    last['type'] === 'ReturnStatement' &&
    returnsOf(body).every((statement) => isTrueOrMessage(statement['argument']))
  );
}

/** The function text with its single parameter typed (`: T`) and parenthesised, or undefined when it cannot be typed. */
function typedFunction(text: string, fn: NodeRecord, type: string | undefined): string | undefined {
  const params = fn['params'] as readonly NodeRecord[];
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

/** Text of the type argument of `makeFilter<T>`, when there is exactly one. */
function typeArgumentText(text: string, call: NodeRecord): string | undefined {
  const holder = call['typeArguments'] ?? call['typeParameters'];
  const params = isRecord(holder) ? holder['params'] : undefined;
  const [only] = listOf(params);
  if (!Array.isArray(params) || params.length !== 1 || !isRecord(only)) return undefined;
  return text.slice(...rangeOf(only));
}

/** The wanted name, or the first numbered variant of it that the function text does not mention at all. */
function freshName(wanted: string, fnText: string): string {
  const used = (name: string): boolean => new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(fnText);
  let name = wanted;
  for (let n = 2; used(name); n += 1) name = wanted + String(n);
  return name;
}

/** True for a function expression the check can wrap: not a declaration, not async, not a generator. */
function isWrappable(fn: NodeRecord | undefined): fn is NodeRecord {
  if (
    fn === undefined ||
    !FUNCTION_TYPES.has(String(fn['type'])) ||
    fn['type'] === 'FunctionDeclaration'
  )
    return false;
  // An async or generator function returns a promise or an iterator, never the message itself.
  return fn['async'] !== true && fn['generator'] !== true;
}

/** The `z.check` wrapper lines around the typed function; names are fresh so they never capture a name the function reads. */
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

/**
 * Reads a `makeFilter` call whose function only returns `true` or a message, and writes the `z.check` that keeps the
 * function and turns a returned message into an issue; undefined for any other call.
 */
export function filterCheck(text: string, call: NodeRecord): string | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const [fn] = args;
  if (args.length !== 1 || !isWrappable(fn) || !everyResultIsProvable(fn['body'] as NodeRecord))
    return undefined;
  const type = typeArgumentText(text, call);
  const typed = typedFunction(text, fn, type);
  if (typed === undefined) return undefined;
  const lineStart = text.lastIndexOf('\n', rangeOf(call)[0] - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
  return wrapper(typed, text.slice(...rangeOf(fn)), type, indent);
}
