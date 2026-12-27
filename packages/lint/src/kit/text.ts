import { isArray } from '@better-effect/kernel/guards';
import type { Node, SourceCode } from '@oxlint/plugins';
import { asRecord, isRecord, isNode, nodesOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

export type ContextMember = 'use' | 'fail' | 'deps' | 'signal' | 'now' | 'sleep' | 'random';

export const CONTEXT_MEMBER_ORDER: readonly ContextMember[] = Object.freeze([
  'use',
  'fail',
  'deps',
  'signal',
  'now',
  'sleep',
  'random',
]);

export function textOf(sourceCode: SourceCode, node: Node): string {
  return sourceCode.getText(node);
}

export function indentBefore(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

export function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const loc = node['loc'];
  const start = isRecord(loc) ? loc['start'] : undefined;
  if (!isRecord(start) || typeof start['line'] !== 'number') return '';
  const line = start['line'];
  return /^\s*/.exec(sourceCode.lines[line - 1] ?? '')?.[0] ?? '';
}

export function paramsText(source: string, fn: NodeRecord): string {
  const params = nodesOf(fn['params']);
  const first = params[0];
  const last = params.at(-1);
  if (first === undefined || last === undefined) return '()';
  return `(${source.slice(rangeOf(first)[0], rangeOf(last)[1])})`;
}

export function contextDestructuring(
  used: ReadonlySet<ContextMember>,
  aliases?: ReadonlyMap<ContextMember, string>,
): string {
  const members = CONTEXT_MEMBER_ORDER.filter((member) => used.has(member)).map((member) => {
    const alias = aliases?.get(member);
    return alias === undefined ? member : `${member}: ${alias}`;
  });
  return members.length === 0 ? '{}' : `{ ${members.join(', ')} }`;
}

function isTypeArgument(value: unknown): value is Node {
  return isNode(value);
}

export function superTypeArgs(node: Node): readonly Node[] {
  const record = asRecord(node);
  for (const key of ['superTypeArguments', 'superTypeParameters']) {
    const holder = record[key];
    if (isRecord(holder) && isArray(holder['params'])) {
      return holder['params'].filter(isTypeArgument);
    }
  }
  return [];
}

const SHORT_ESCAPES: Readonly<Record<string, string>> = Object.freeze({
  '\\': '\\\\',
  "'": "\\'",
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
});

const ESCAPED_SEPARATORS: ReadonlySet<string> = new Set(['\u007f', '\u2028', '\u2029']);

function needsEscape(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  const loneSurrogate = code >= 0xd800 && code <= 0xdfff;
  return code < 0x20 || loneSurrogate || ESCAPED_SEPARATORS.has(char) || char in SHORT_ESCAPES;
}

function escapeChar(char: string): string {
  return SHORT_ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

export function quoteString(text: string): string {
  return `'${Array.from(text, (char) => (needsEscape(char) ? escapeChar(char) : char)).join('')}'`;
}
