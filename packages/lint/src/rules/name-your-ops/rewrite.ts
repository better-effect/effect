import { childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** True when the subtree mentions `this`, `arguments` (arrow bodies only) or the identifier `name`. */
export function rewriteChangesMeaning(body: NodeRecord, name: string, isArrow: boolean): boolean {
  const own = body['id'];
  const stack: NodeRecord[] = [...childNodes(body)].filter((child) => child !== own);
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (isArrow && node['type'] === 'ThisExpression') return true;
    if (node['type'] === 'Identifier') {
      if (node['name'] === name) return true;
      if (isArrow && node['name'] === 'arguments') return true;
    }
    stack.push(...childNodes(node));
  }
  return false;
}

const ARROW_TAIL = /\s*=>\s*$/;
const FUNCTION_HEAD = /^(async\s+function|function)(\s*\*)?\s*/;

function sliceOf(text: string, node: unknown): string {
  if (!isRecord(node)) return '';
  const [start, end] = rangeOf(node);
  return text.slice(start, end);
}

/** Named function expression text for an arrow with a block body, keeping async, type parameters, parameters and return type. */
export function namedFromArrow(arrow: NodeRecord, name: string, text: string): string | undefined {
  const body = arrow['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return undefined;
  const [start] = rangeOf(arrow);
  const [bodyStart] = rangeOf(body);
  let head = text.slice(start, bodyStart);
  const isAsync = arrow['async'] === true;
  if (isAsync) head = head.replace(/^async\s+/, '');
  let typeParams = '';
  const typeParameters = arrow['typeParameters'];
  if (isRecord(typeParameters)) {
    typeParams = sliceOf(text, typeParameters);
    head = head.slice(head.indexOf(typeParams) + typeParams.length);
  }
  head = head.replace(ARROW_TAIL, '');
  const signature = head.trimStart().startsWith('(') ? head.trimStart() : `(${head.trim()})`;
  const bodyText = sliceOf(text, body);
  return `${isAsync ? 'async ' : ''}function ${name}${typeParams}${signature} ${bodyText}`;
}

/** Anonymous function expression text with `name` inserted after the `function` keyword. */
export function namedFromFunction(fn: NodeRecord, name: string, text: string): string {
  return sliceOf(text, fn).replace(FUNCTION_HEAD, `$1$2 ${name}`);
}
