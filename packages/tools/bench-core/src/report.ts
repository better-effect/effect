import { notImplemented } from '@better-effect/kernel';
import type { PairResult } from './model.ts';

export const formatReport: (results: readonly PairResult[]) => string = notImplemented;

export const exitCode: (results: readonly PairResult[]) => number = notImplemented;
