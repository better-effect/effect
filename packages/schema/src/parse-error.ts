import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
import { readable } from './airlocks/readable.ts';
import type { FormatIssuesOptions, Issue } from './types.ts';

const ParseErrorBase: NamedErrorConstructor<'ParseError'> = Object.freeze(NamedError('ParseError'));

export class ParseError extends ParseErrorBase<{
  readonly issues: readonly Issue[];
  readonly message: string;
}> {}

const MAX_SHOWN = 80;
const UNREADABLE = '<unreadable>';

function shorten(text: string): string {
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
}

function show(value: unknown): string {
  if (typeof value === 'string') return `'${shorten(value)}'`;
  const text = readable<unknown>(() =>
    typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value),
  );
  return typeof text?.value === 'string' ? shorten(text.value) : UNREADABLE;
}

function found(
  input: unknown,
  path: readonly PropertyKey[],
): { readonly text: string } | undefined {
  let current: unknown = input;
  for (const key of path) {
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, key)) {
      return undefined;
    }
    const holder = current;
    const step = readable<unknown>(() => Reflect.get(holder, key));
    if (step === undefined) return { text: UNREADABLE };
    current = step.value;
  }
  return { text: show(current) };
}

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
