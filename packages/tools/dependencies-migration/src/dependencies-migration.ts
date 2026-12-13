import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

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

export interface Ports {
  readonly gh: (args: readonly string[]) => SyncResult<string, Error>;
  readonly pause: (seconds: number) => unknown;
}

export const parseOptions: (args: readonly string[]) => Options | undefined = notImplemented;

export const run: (args: readonly string[], ports?: Ports) => Outcome = notImplemented;
