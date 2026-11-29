import type { SourceCode } from '@oxlint/plugins';
import { childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** `String(<message>)` calls inside `body` as ranges, the port already receives a string. */
function stringCalls(body: NodeRecord, message: string): readonly (readonly [number, number])[] {
  const hits: (readonly [number, number])[] = [];
  const walk = (node: NodeRecord): void => {
    const args = node['arguments'];
    if (
      node['type'] === 'CallExpression' &&
      nameOf(node['callee']) === 'String' &&
      Array.isArray(args) &&
      args.length === 1 &&
      nameOf(args[0]) === message
    ) {
      hits.push(rangeOf(node));
      return;
    }
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  return hits;
}

/**
 * Log dependency entry for the logger function of `Logger.layer([Logger.make(({ message }) => body)])`:
 * `{ log: (message: string) => body }` with `String(message)` reduced to `message`. Undefined for other shapes.
 */
export function logDependencyEntry(sourceCode: SourceCode, make: NodeRecord): string | undefined {
  const args = make['arguments'] as readonly NodeRecord[];
  const fn = args[0];
  if (args.length !== 1 || fn?.['type'] !== 'ArrowFunctionExpression' || fn['async'] === true) {
    return undefined;
  }
  const params = fn['params'] as readonly NodeRecord[];
  const pattern = params[0];
  const properties = pattern?.['type'] === 'ObjectPattern' ? pattern['properties'] : undefined;
  if (params.length !== 1 || !Array.isArray(properties) || properties.length !== 1)
    return undefined;
  const property: unknown = properties[0];
  if (!isRecord(property) || property['type'] !== 'Property') return undefined;
  const message = nameOf(property['value']);
  if (message === undefined || nameOf(property['key']) !== 'message') return undefined;
  const body = fn['body'] as NodeRecord;
  const [start, end] = rangeOf(body);
  let text = '';
  let position = start;
  for (const [from, upTo] of [...stringCalls(body, message)].sort((a, b) => a[0] - b[0])) {
    text += sourceCode.text.slice(position, from) + message;
    position = upTo;
  }
  text += sourceCode.text.slice(position, end);
  const wrapped = body['type'] === 'ObjectExpression' ? `(${text})` : text;
  return `{ log: (${message}: string) => ${wrapped} }`;
}
