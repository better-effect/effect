import type { EffectChain } from './lockfile.ts';

/** The Effect packages of a lockfile the reader understands, or why it cannot read the file. */
export type LockfileEffects =
  | { readonly kind: 'ok'; readonly items: readonly EffectChain[] }
  | { readonly kind: 'invalid'; readonly reason: string };

/** The deepest nesting of npm v1 `dependencies` the reader accepts. */
export const MAX_NPM_NESTING = 256;

/** Reads one lockfile and never reports a file it cannot read as free of Effect packages. */
export function readLockfileEffects(file: string, text: string): LockfileEffects {
  throw new Error('not implemented', { cause: { file, text } });
}
