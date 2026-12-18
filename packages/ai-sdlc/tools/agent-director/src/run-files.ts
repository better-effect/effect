import type { Op } from '@better-effect/kernel';
import type { StateError } from './errors.ts';

export interface RunFiles {
  readonly list: (dir: string) => Op<readonly string[], StateError>;
  readonly exists: (path: string) => Op<boolean, StateError>;
  readonly readText: (path: string) => Op<string | undefined, StateError>;
  readonly writeText: (path: string, text: string) => Op<void, StateError>;
  readonly appendText: (path: string, text: string) => Op<void, StateError>;
  readonly remove: (path: string) => Op<void, StateError>;
  readonly rename: (from: string, to: string) => Op<void, StateError>;
  readonly newestChange: (dir: string) => Op<number | undefined, StateError>;
}
