import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Logger method of each Effect log function. */
export const LEVEL_OF: Readonly<Record<string, string>> = Object.freeze({
  log: 'info',
  logDebug: 'debug',
  logTrace: 'debug',
  logInfo: 'info',
  logWarning: 'warn',
  logError: 'error',
  logFatal: 'error',
});

function isString(node: NodeRecord): boolean {
  return node['type'] === 'Literal' && typeof node['value'] === 'string';
}

function quoted(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r');
  return `'${escaped}'`;
}

function templateEscaped(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
}

/** Text between the backticks of a template literal. */
function templateInner(sourceCode: SourceCode, node: NodeRecord): string {
  return sourceCode.getText(asNode(node)).slice(1, -1);
}

/**
 * Argument text of a logger call for the arguments of an Effect log call: one message (string arguments joined
 * with one space; a lone string or template stays as written; other arguments written `${String(x)}` in a template)
 * and, when the last of several arguments is an object literal, a fields argument. Undefined for spread arguments.
 */
export function loggerArguments(
  sourceCode: SourceCode,
  args: readonly NodeRecord[],
): string | undefined {
  if (args.length === 0 || args.some((arg) => arg['type'] === 'SpreadElement')) return undefined;
  const last = args[args.length - 1];
  const hasFields = args.length > 1 && last !== undefined && last['type'] === 'ObjectExpression';
  const messages = hasFields ? args.slice(0, -1) : args;
  const fields = hasFields ? `, ${sourceCode.getText(asNode(last))}` : '';
  return `${messageText(sourceCode, messages)}${fields}`;
}

/** The message argument: a lone string or template as written, joined strings quoted, anything else a template. */
function messageText(sourceCode: SourceCode, messages: readonly NodeRecord[]): string {
  const [only] = messages;
  if (messages.length === 1 && only !== undefined) {
    if (isString(only) || only['type'] === 'TemplateLiteral')
      return sourceCode.getText(asNode(only));
  }
  if (messages.every(isString)) {
    return quoted(messages.map((message) => String(message['value'])).join(' '));
  }
  const parts = messages.map((message) => {
    if (isString(message)) return templateEscaped(String(message['value']));
    if (message['type'] === 'TemplateLiteral') return templateInner(sourceCode, message);
    return `\${String(${sourceCode.getText(asNode(message))})}`;
  });
  return `\`${parts.join(' ')}\``;
}

/** True for a record with a string `type`; helper for callers narrowing `unknown`. */
export function isNodeRecord(value: unknown): value is NodeRecord {
  return isRecord(value) && typeof value['type'] === 'string';
}
