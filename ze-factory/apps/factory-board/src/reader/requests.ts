import { notImplemented } from '@better-effect/kernel';
import type { ReadDeps, ReaderMemory } from './types.ts';

export const readOnce: (deps: ReadDeps, memory: ReaderMemory) => Promise<ReaderMemory> =
  notImplemented;
