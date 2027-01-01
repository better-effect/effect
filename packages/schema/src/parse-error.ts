import { NamedError, settleSync } from '@better-effect/core';
import type { FormatIssuesOptions, Issue } from './types.ts';

/**
 * The failure of `decode` and `encode`: it holds the list of issues that the validator found.
 * @see https://better-effect.dev/api/schema/ParseError
 */
export class ParseError extends NamedError('ParseError')<{
  readonly issues: readonly Issue[];
  readonly message: string;
}> {
  declare readonly input: unknown;
}

const MAX_SHOWN = 80;
const UNREADABLE = '<unreadable>';

function shorten(text: string): string {
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
}

function show(value: unknown): string {
  if (typeof value === 'string') return `'${shorten(value)}'`;
  const text = settleSync<unknown>(() =>
    typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value),
  );
  return text.kind === 'ok' && typeof text.value === 'string' ? shorten(text.value) : UNREADABLE;
}

function found(
  input: unknown,
  path: readonly PropertyKey[],
): { readonly text: string } | undefined {
  let current: unknown = input;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    const holder = current;
    const step = settleSync((): { readonly value: unknown } | undefined =>
      Object.hasOwn(holder, key) ? { value: Reflect.get(holder, key) } : undefined,
    );
    if (step.kind !== 'ok') return { text: UNREADABLE };
    if (step.value === undefined) return undefined;
    current = step.value.value;
  }
  return { text: show(current) };
}

/**
 * Writes a list of issues as text, one line for each issue with its path and message.
 * @see https://better-effect.dev/api/schema/formatIssues
 */
export function formatIssues(issues: readonly Issue[], options?: FormatIssuesOptions): string {
  return issues
    .map((issue) => {
      const prefix = issue.path.length === 0 ? '' : `${issue.path.map(String).join('.')}: `;
      const line = `${prefix}${issue.message}`;
      if (options?.includeInput !== true) return line;
      const value = found(options.input, issue.path);
      return value === undefined ? line : `${line}, got ${value.text}`;
    })
    .join('\n');
}
