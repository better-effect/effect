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

/** Quoted string literal for `text`: stub until GREEN (T-1397). */
export function quoteString(text: string): string {
  throw new Error(`not implemented: ${text}`);
}
