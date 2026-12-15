import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';

export interface BeforeRoots {
  readonly root: string;
  readonly path: string;
}

export interface Portable {
  readonly root: string;
  readonly text: (value: string) => string;
  readonly scrubJson: (json: string) => string;
}

export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const portableOf: (cwd: string, ports: Ports, before?: BeforeRoots) => Op<Portable> =
  notImplemented;
