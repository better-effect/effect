import type { SyncResult } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { VocabularyError } from '../vocabulary-check.ts';

export const readJson: (text: string) => SyncResult<unknown, SyntaxError> = notImplemented;

export const compileRegExp: (source: string) => SyncResult<RegExp, SyntaxError> = notImplemented;

export const guardedRun: (execute: () => number) => SyncResult<number, VocabularyError> =
  notImplemented;
