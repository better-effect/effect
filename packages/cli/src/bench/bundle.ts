import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { constants, brotliCompressSync, gzipSync } from 'node:zlib';
import type { Ports } from '../ports.ts';
import type { Worktree } from './types.ts';

export type EntryMap = Readonly<Record<string, string>>;

export interface BundleSize {
  readonly raw: number;
  readonly rawGzip: number;
  readonly min: number;
  readonly minGzip: number;
  readonly minBrotli: number;
}

export type BundleSizes = Readonly<Record<string, BundleSize>>;

export const GZIP_LEVEL = 9;

export const BROTLI_QUALITY = 11;

export function ownRslibScript(): string {
  const manifest = createRequire(import.meta.url).resolve('@rslib/core/package.json');
  return join(dirname(manifest), 'bin', 'rslib.js');
}

export function gzipSize(bytes: Uint8Array): number {
  return gzipSync(bytes, { level: GZIP_LEVEL }).length;
}

export function brotliSize(bytes: Uint8Array): number {
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } })
    .length;
}

export const configEntries: (side: Worktree, ports: Ports) => Op<EntryMap | undefined> =
  notImplemented;

export const readEntries: (side: Worktree, ports: Ports) => Op<EntryMap> = notImplemented;

export interface BundleOptions {
  readonly rslibScript?: string;
}

export const measureBundles: (
  side: Worktree,
  entries: EntryMap,
  ports: Ports,
  options?: BundleOptions,
) => Op<BundleSizes> = notImplemented;
