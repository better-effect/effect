import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { check } from '../check.ts';

export const CHILD_CHECK_OUTPUT_LIMIT: number = 64 * 1024 * 1024;

export class ChildCheckError extends NamedError('ChildCheckError')<{
  readonly message: string;
  readonly code: number;
  readonly detail: string;
}> {}

export const childCheck: typeof check = notImplemented;
