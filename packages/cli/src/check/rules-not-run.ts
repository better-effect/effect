import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckPreset } from '../types.ts';

export const rulesNotRunLines: (
  cwd: string,
  ports: Ports,
  scope: readonly string[],
  presets: readonly CheckPreset[],
) => Op<readonly string[]> = notImplemented;
