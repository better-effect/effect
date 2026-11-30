import type { Node, SourceCode } from '@oxlint/plugins';
import { asRecord, isRecord, isNode } from './ast.ts';

/** Context members a generated op body may destructure. */
export type ContextMember = 'use' | 'fail' | 'deps' | 'signal' | 'now' | 'sleep' | 'random';

/** Fixed order of context members in generated destructuring. */
export const CONTEXT_MEMBER_ORDER: readonly ContextMember[] = [
  'use',
  'fail',
  'deps',
  'signal',
  'now',
  'sleep',
  'random',
];

/** Source text of `node`. */
export function textOf(sourceCode: SourceCode, node: Node): string {
  return sourceCode.getText(node);
}

/** Destructuring pattern of the used members in fixed order: use, fail, deps, signal, now, sleep, random. */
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

/** Type arguments of a class `extends` clause, under typescript-eslint (`superTypeArguments`) or oxc naming. */
export function superTypeArgs(node: Node): readonly Node[] {
  const record = asRecord(node);
  for (const key of ['superTypeArguments', 'superTypeParameters']) {
    const holder = record[key];
    if (isRecord(holder) && Array.isArray(holder['params'])) {
      return (holder['params'] as readonly unknown[]).filter(isNode) as unknown as readonly Node[];
    }
  }
  return [];
}

const SHORT_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  "'": "\\'",
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

/** Characters besides controls and lone surrogates that a single-quoted literal writes as escapes: DEL, U+2028, U+2029. */
const ESCAPED_SEPARATORS: ReadonlySet<string> = new Set(['\u007f', '\u2028', '\u2029']);

function needsEscape(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  const loneSurrogate = code >= 0xd800 && code <= 0xdfff;
  return code < 0x20 || loneSurrogate || ESCAPED_SEPARATORS.has(char) || char in SHORT_ESCAPES;
}

function escapeChar(char: string): string {
  return SHORT_ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

/**
 * Source text of a single-quoted string literal that holds `text`. Writes the quote, the backslash, every control
 * character, DEL, U+2028 / U+2029 and lone surrogates as escapes, so the literal is one line and reads back as `text`.
 */
export function quoteString(text: string): string {
  return `'${Array.from(text, (char) => (needsEscape(char) ? escapeChar(char) : char)).join('')}'`;
}
