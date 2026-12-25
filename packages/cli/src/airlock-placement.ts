import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { AirlockPlacement } from './airlock-clashes.ts';
import type { Ports } from './ports.ts';

export interface PlacementInput {
  readonly cwd: string;
  readonly mark: string;
  readonly files: readonly string[];
  readonly borders: ReadonlyMap<string, readonly string[]>;
  readonly fail: (file: string, cause: unknown) => void;
}

export const placeAirlocks: (
  input: PlacementInput,
  ports: Ports,
) => Op<AirlockPlacement | undefined> = notImplemented;
