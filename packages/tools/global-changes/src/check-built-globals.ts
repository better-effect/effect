import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';

export const PACKAGES_DIR = 'packages';
export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

export const main: (args: readonly string[], cwd: string) => Op<number> = notImplemented;
