import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const CHANGED_SHOWN = 5;
export const BASE_FETCH_WAITS_MS: readonly number[] = Object.freeze([2_000, 5_000]);

export interface BaseStand {
  readonly mainSha: string;
  readonly dirty: readonly string[];
  readonly newerSelf: boolean;
  readonly behind?: boolean;
  readonly pendingSelf?: boolean;
  readonly changed?: readonly string[];
  readonly fetchFailed?: string;
}
export type BaseFetched =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: GitError; readonly detail: string };
export interface StandInput {
  readonly mainClone: string;
  readonly baseRef: string;
  readonly startSha: string;
  readonly selfPaths: readonly string[];
  readonly follow?: boolean;
  readonly mayMove?: boolean;
  readonly watched?: readonly string[];
  readonly lock?: SerialLock;
  readonly fetchWaitsMs?: readonly number[];
}

function followed(
  git: GitPort,
  input: StandInput,
  dirty: readonly string[],
): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base-follow')(async (ctx) => {
    const head = await ctx.use(git.head(input.mainClone));
    const target = await ctx.use(git.revParse(input.baseRef));
    const watched = input.watched ?? input.selfPaths;
    if (target === undefined) return { mainSha: head, dirty, newerSelf: false, behind: false };
    const changed = await ctx.use(git.changedFiles(input.startSha, target, watched));
    const newerSelf = changed.length > 0;
    const shown = changed.slice(0, CHANGED_SHOWN);
    if (head === target || dirty.length > 0) {
      return { mainSha: head, dirty, newerSelf, behind: false, pendingSelf: false, changed: shown };
    }
    if (newerSelf) {
      return { mainSha: head, dirty, newerSelf, behind: true, pendingSelf: true, changed: shown };
    }
    if (input.mayMove === true) {
      const mainSha = await ctx.use(git.standOn(input.baseRef));
      return { mainSha, dirty, newerSelf, behind: false, pendingSelf: false, changed: shown };
    }
    return { mainSha: head, dirty, newerSelf, behind: true, pendingSelf: false, changed: shown };
  });
}

function pinned(
  git: GitPort,
  input: StandInput,
  dirty: readonly string[],
): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base-pinned')(async (ctx) => {
    const base = input.startSha === '' ? input.baseRef : input.startSha;
    const mainSha = await ctx.use(dirty.length > 0 ? git.head(input.mainClone) : git.standOn(base));
    const changed = await ctx.use(git.changedFiles(input.startSha, input.baseRef, input.selfPaths));
    return { mainSha, dirty, newerSelf: changed.length > 0 };
  });
}

function fetchOnce(git: GitPort): Op<BaseFetched> {
  return recover(
    map(git.fetch(), (): BaseFetched => ({ ok: true })),
    {
      GitError: (error): BaseFetched => ({
        ok: false,
        error,
        detail: error.stderr === '' ? error.message : error.stderr,
      }),
    },
  );
}

export function fetchBase(
  git: GitPort,
  waits: readonly number[] = BASE_FETCH_WAITS_MS,
): Op<BaseFetched> {
  return op('fetch-base')(async (ctx) => {
    let last = await ctx.use(fetchOnce(git));
    for (const wait of waits) {
      if (last.ok) return last;
      await ctx.sleep(wait);
      last = await ctx.use(fetchOnce(git));
    }
    return last;
  });
}

function localStand(
  git: GitPort,
  input: StandInput,
  fetched: BaseFetched,
): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base-local')(async (ctx) => {
    if (!fetched.ok && (await ctx.use(git.revParse(input.baseRef))) === undefined) {
      return ctx.fail(fetched.error);
    }
    const dirty = await ctx.use(git.status(input.mainClone));
    const stand = await ctx.use(
      input.follow === true ? followed(git, input, dirty) : pinned(git, input, dirty),
    );
    return fetched.ok ? stand : { ...stand, fetchFailed: fetched.detail };
  });
}

export function standOnBase(git: GitPort, input: StandInput): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base')(async (ctx) => {
    const fetched = await ctx.use(fetchBase(git, input.fetchWaitsMs));
    const local = localStand(git, input, fetched);
    return ctx.use(input.lock === undefined ? local : input.lock.run(local));
  });
}
