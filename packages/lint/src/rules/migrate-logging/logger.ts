import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** Name the message is bound to when the callback reads only `message` through destructuring; undefined for any other parameter. */
function messageName(fn: NodeRecord): string | undefined {
  const params = fn['params'] as readonly NodeRecord[];
  const pattern = params[0];
  const properties = pattern?.['type'] === 'ObjectPattern' ? pattern['properties'] : undefined;
  if (params.length !== 1 || !Array.isArray(properties) || properties.length !== 1) {
    return undefined;
  }
  const property: unknown = properties[0];
  if (!isRecord(property) || property['type'] !== 'Property' || property['computed'] === true) {
    return undefined;
  }
  return nameOf(property['key']) === 'message' ? nameOf(property['value']) : undefined;
}

/**
 * Factory entry text for `Logger.make(({ message }) => body)`: a `log` factory whose logger writes every level
 * through the callback and keeps `child` from `consoleLogger()`. Undefined when the callback reads more than the
 * message or is not a plain arrow function.
 */
export function loggerFactory(
  sourceCode: SourceCode,
  make: NodeRecord,
  indent: string,
): string | undefined {
  const args = make['arguments'] as readonly NodeRecord[];
  const fn = args[0];
  if (args.length !== 1 || fn?.['type'] !== 'ArrowFunctionExpression' || fn['async'] === true) {
    return undefined;
  }
  const message = messageName(fn);
  if (message === undefined) return undefined;
  const body = fn['body'] as NodeRecord;
  const bodyText = sourceCode.getText(asNode(body));
  const wrapped = body['type'] === 'ObjectExpression' ? `(${bodyText})` : bodyText;
  const inner = `${indent}    `;
  return [
    '{',
    `${indent}  log: () => {`,
    `${inner}const write = (${message}: string) => ${wrapped};`,
    `${inner}return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };`,
    `${indent}  },`,
    `${indent}}`,
  ].join('\n');
}
