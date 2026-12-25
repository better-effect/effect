import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from './ports.ts';

export interface PolicyFailure {
  readonly message: string;
  readonly files: readonly string[];
}

export interface AirlockPolicy {
  readonly borders: ReadonlyMap<string, readonly string[]>;
  readonly failure?: PolicyFailure;
}

export const readAirlockPolicy: (
  cwd: string,
  files: readonly string[],
  ports: Ports,
) => Op<AirlockPolicy> = notImplemented;
