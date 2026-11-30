/* eslint-disable @typescript-eslint/no-unused-vars -- stub: arguments come into use with the implementation */
// ParseError and formatIssues. Stub: the real implementation comes with GREEN.
import { Tagged } from '@better-effect/core';
import type { TaggedConstructor } from '@better-effect/core';
import type { FormatIssuesOptions, Issue } from './types.ts';

const ParseErrorBase: TaggedConstructor<'ParseError'> = Tagged('ParseError');

export class ParseError extends ParseErrorBase<{
  readonly issues: readonly Issue[];
  readonly message: string;
}> {
  constructor(fields: { readonly issues: readonly Issue[]; readonly message: string }) {
    super(fields);
    throw new Error('not implemented');
  }
}

export function formatIssues(_issues: readonly Issue[], _options?: FormatIssuesOptions): string {
  throw new Error('not implemented');
}
