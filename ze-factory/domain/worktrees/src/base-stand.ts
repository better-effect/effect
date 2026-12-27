import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { NETWORK_WAITS_MS, tryGitAgain } from './git-retry.ts';

export const CHANGED_SHOWN = 5;
export const BASE_FETCH_WAITS_MS: readonly number[] = NETWORK_WAITS_MS;

export interface NewerSelf {
  readonly sha: string;
  readonly paths: readonly string[];
}

export interface BaseStand {
  readonly mainSha: string;
  readonly dirty: readonly string[];
  readonly newerSelf: boolean;
  readonly behind?: boolean;
  readonly pendingSelf?: boolean;
  readonly changed?: readonly string[];
  readonly newer?: NewerSelf;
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
  readonly pages?: readonly string[];
  readonly watched?: readonly string[];
  readonly ignored?: (path: string) => boolean;
  readonly lock?: SerialLock;
  readonly fetchLock?: SerialLock;
  readonly fetchWaitsMs?: readonly number[];
}

function mayMoveTo(
  git: GitPort,
  input: StandInput,
  move: { readonly head: string; readonly target: string },
): Op<boolean, GitError> {
  return op<{ errors: GitError }>('stand-may-move')(async (ctx) => {
    if (input.mayMove !== true) return false;
    const pages = input.pages ?? [];
    if (pages.length === 0) return true;
    return (await ctx.use(git.changedFiles(move.head, move.target, pages))).length === 0;
  });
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
    const found = await ctx.use(git.changedFiles(input.startSha, target, watched));
    const { ignored } = input;
    const changed = ignored === undefined ? found : found.filter((path) => !ignored(path));
    const newerSelf = changed.length > 0;
    const shown = {
      changed: changed.slice(0, CHANGED_SHOWN),
      ...(newerSelf ? { newer: { sha: target, paths: changed } } : {}),
    };
    if (head === target || dirty.length > 0) {
      return { mainSha: head, dirty, newerSelf, behind: false, pendingSelf: false, ...shown };
    }
    if (newerSelf) {
      return { mainSha: head, dirty, newerSelf, behind: true, pendingSelf: true, ...shown };
    }
    if (await ctx.use(mayMoveTo(git, input, { head, target }))) {
      const mainSha = await ctx.use(git.standOn(input.baseRef));
      return { mainSha, dirty, newerSelf, behind: false, pendingSelf: false, ...shown };
    }
    return { mainSha: head, dirty, newerSelf, behind: true, pendingSelf: false, ...shown };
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

export function fetchBase(
  git: GitPort,
  waits: readonly number[] = BASE_FETCH_WAITS_MS,
): Op<BaseFetched> {
  return map(
    tryGitAgain(() => git.fetch(), waits),
    (done): BaseFetched => (done.ok ? { ok: true } : done),
  );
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
    const fetching = fetchBase(git, input.fetchWaitsMs);
    const { fetchLock } = input;
    const fetched = await ctx.use(fetchLock === undefined ? fetching : fetchLock.run(fetching));
    const local = localStand(git, input, fetched);
    return ctx.use(input.lock === undefined ? local : input.lock.run(local));
  });
}
