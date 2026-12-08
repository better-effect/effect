import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { BoundaryCheckError } from '../errors.ts';

export const readJsonFile: (file: string) => Promise<Result<unknown, BoundaryCheckError>> =
  notImplemented;

export const exportGraph: (cwd: string) => Promise<Result<unknown, BoundaryCheckError>> =
  notImplemented;
