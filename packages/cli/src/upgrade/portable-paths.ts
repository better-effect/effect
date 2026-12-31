import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { BeforeRoots } from './portable.ts';

export interface PortablePaths {
  readonly root: string;
  readonly text: (value: string) => string;
  readonly scrubJSON: (json: string) => string;
}

export const portablePathsOf: (
  cwd: string,
  ports: Ports,
  before?: BeforeRoots,
) => Op<PortablePaths> = notImplemented;
