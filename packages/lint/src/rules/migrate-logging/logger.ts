import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { childOf } from '../../kit/node-guards.ts';

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function messageName(fn: NodeRecord): string | undefined {
  const params = nodesOf(fn['params']);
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

function loggerLines(
  sourceCode: SourceCode,
  make: NodeRecord,
): { readonly write: string; readonly result: string } | undefined {
  const args = nodesOf(make['arguments']);
  const fn = args[0];
  if (args.length !== 1 || fn?.['type'] !== 'ArrowFunctionExpression' || fn['async'] === true) {
    return undefined;
  }
  const message = messageName(fn);
  if (message === undefined) return undefined;
  const body = childOf(fn, 'body');
  if (body === undefined) return undefined;
  const bodyText = sourceCode.getText(asNode(body));
  const wrapped = body['type'] === 'ObjectExpression' ? `(${bodyText})` : bodyText;
  return {
    write: `const write = (${message}: string) => ${wrapped};`,
    result: 'return { ...consoleLogger(), debug: write, info: write, warn: write, error: write };',
  };
}

export function standaloneLoggerBlock(
  sourceCode: SourceCode,
  make: NodeRecord,
  indent: string,
  closeIndent: string,
): string | undefined {
  const lines = loggerLines(sourceCode, make);
  return lines === undefined
    ? undefined
    : `{\n${indent}${lines.write}\n${indent}${lines.result}\n${closeIndent}}`;
}

export function loggerFactory(
  sourceCode: SourceCode,
  make: NodeRecord,
  indent: string,
  plain = false,
): string | undefined {
  const lines = loggerLines(sourceCode, make);
  if (lines === undefined) return undefined;
  const inner = `${indent}    `;
  return [
    '{',
    `${indent}  log: ${plain ? '(() => {' : '() => {'}`,
    `${inner}${lines.write}`,
    `${inner}${lines.result}`,
    `${indent}  }${plain ? ')()' : ''},`,
    `${indent}}`,
  ].join('\n');
}
