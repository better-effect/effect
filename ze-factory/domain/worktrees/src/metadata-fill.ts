import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort, Ran } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';

export const METADATA_FILL_ARGS: readonly string[] = Object.freeze([
  'install',
  '--lockfile-only',
  '--ignore-scripts',
]);

export interface FillInput {
  readonly git: Pick<GitPort, 'showFile'>;
  readonly files: Pick<RunFiles, 'remove' | 'writeText'>;
  readonly privateDir: string;
  readonly run: (folder: string) => Op<Ran | undefined>;
}

export const metadataMissing: (ran: Ran) => boolean = notImplemented;
export const fillManifest: (packages: readonly string[]) => string = notImplemented;
export const fillMetadata: (input: FillInput) => Op<boolean> = notImplemented;
