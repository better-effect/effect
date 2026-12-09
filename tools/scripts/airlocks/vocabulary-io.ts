import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { VocabularyError } from '../vocabulary-model.ts';

export function readJson(text: string): SyncResult<unknown, SyntaxError> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    (thrown) => (thrown instanceof SyntaxError ? thrown : undefined),
  );
}

export function compileRegExp(source: string): SyncResult<RegExp, SyntaxError> {
  return airlockSync(
    () => new RegExp(source, 'u'),
    (thrown) => (thrown instanceof SyntaxError ? thrown : undefined),
  );
}

export function checkVocabulary(execute: () => number): SyncResult<number, VocabularyError> {
  return airlockSync(execute, (thrown) => (thrown instanceof VocabularyError ? thrown : undefined));
}
