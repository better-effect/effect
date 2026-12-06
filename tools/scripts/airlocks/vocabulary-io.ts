import type { Result } from '@better-effect/core';
import type { VocabularyError } from '../vocabulary-check.ts';

export type SyncResult<A, E> = Exclude<Result<A, E>, { readonly kind: 'aborted' }>;

export function readJson(text: string): SyncResult<unknown, SyntaxError> {
  throw notImplemented(text);
}

export function compileRegExp(source: string): SyncResult<RegExp, SyntaxError> {
  throw notImplemented(source);
}

export function guardedRun(execute: () => number): SyncResult<number, VocabularyError> {
  throw notImplemented(execute);
}
