import type { Op, Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { ProjectInfo } from '../types.ts';

export const selectedScope: (
  project: ProjectInfo,
  ports: Ports,
  files: readonly string[],
) => Op<Result<readonly string[], string>> = notImplemented;
