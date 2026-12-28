import type { Op } from '@better-effect/kernel';
import type { GhFailure } from './gh-support.ts';

export type GhSend = (
  args: readonly string[],
  options: { readonly timeoutMs: number; readonly pageRows?: number },
) => Op<string, GhFailure>;

export type HeldRows = (item: number, part: 'comments' | 'blockers') => Op<string | undefined>;

export interface GhParts {
  readonly token?: string;
  readonly send?: GhSend;
  readonly held?: HeldRows;
}

export type GhAccess = string | GhParts;

export function accessOf(access: GhAccess): GhParts {
  return typeof access === 'string' ? { token: access } : access;
}
