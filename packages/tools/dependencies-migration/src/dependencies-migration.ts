import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Tracker } from './tracker.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'dependencies-migration:';
export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const SHOWN_LINKS = 20;
export const USAGE = 'usage: dependencies-migration [--dry-run] [--repo <owner/name>]';

export interface Options {
  readonly dryRun: boolean;
  readonly repository: string;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export function parseOptions(args: readonly string[]): Options | undefined {
  let dryRun = false;
  let repository = DEFAULT_REPOSITORY;
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (name === '--dry-run') dryRun = true;
    else if (name === '--repo' && args[index + 1] !== undefined) {
      repository = args[index + 1] ?? DEFAULT_REPOSITORY;
      index += 1;
    } else return undefined;
  }
  return { dryRun, repository };
}

export const migrateDependencies: (args: readonly string[], tracker?: Tracker) => Op<Outcome> =
  notImplemented;
