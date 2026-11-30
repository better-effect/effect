/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from '../ports.ts';
import type { Worktree } from './types.ts';

/** Entry name to source path (relative to the worktree), for example `{ lambda: 'src/index.ts' }`. */
export type EntryMap = Readonly<Record<string, string>>;

/** Sizes of one built entry, in bytes. */
export interface BundleSize {
  /** Output of the build as the project configures it. */
  readonly raw: number;
  /** Minified output (equal to `raw` when the project already minifies). */
  readonly min: number;
  /** Minified output, gzip level 9. */
  readonly minGzip: number;
  /** Minified output, brotli quality 11. */
  readonly minBrotli: number;
}

/** Sizes per entry name. */
export type BundleSizes = Readonly<Record<string, BundleSize>>;

/** Gzip level used for sizes. */
export const GZIP_LEVEL = 9;

/** Brotli quality used for sizes. */
export const BROTLI_QUALITY = 11;

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Size of `bytes` after gzip at level 9. */
export function gzipSize(_bytes: Uint8Array): number {
  return notImplemented();
}

/** Size of `bytes` after brotli at quality 11. */
export function brotliSize(_bytes: Uint8Array): number {
  return notImplemented();
}

/** Entries of a worktree: the `source.entry` of its rslib config (imported), else the entry named by package.json `main`, else `{ index: 'src/index.ts' }`. */
export function readEntries(_side: Worktree, _ports: Ports): Promise<EntryMap> {
  return notImplemented();
}

/** Builds the worktree with the project's bundler (`rslib build`; a second build with minify on when the project does not minify) and measures each entry; a failed build rejects with a `BenchError` coded `build/failed` (exit 7). */
export function measureBundles(
  _side: Worktree,
  _entries: EntryMap,
  _ports: Ports,
): Promise<BundleSizes> {
  return notImplemented();
}
