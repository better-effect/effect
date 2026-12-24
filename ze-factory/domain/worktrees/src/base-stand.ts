import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const CHANGED_SHOWN = 5;

export interface BaseStand {
  readonly mainSha: string;
  readonly dirty: readonly string[];
  readonly newerSelf: boolean;
  readonly behind?: boolean;
  readonly pendingSelf?: boolean;
  readonly changed?: readonly string[];
}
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
  readonly fetched?: boolean;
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
    const shown = changed.slice(0, CHANGED_SHOWN);
    if (head === target || dirty.length > 0) {
      return { mainSha: head, dirty, newerSelf, behind: false, pendingSelf: false, changed: shown };
    }
    if (newerSelf) {
      return { mainSha: head, dirty, newerSelf, behind: true, pendingSelf: true, changed: shown };
    }
    if (await ctx.use(mayMoveTo(git, input, { head, target }))) {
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

export function standOnBase(git: GitPort, input: StandInput): Op<BaseStand, GitError> {
  return op<{ errors: GitError }>('stand-on-base')(async (ctx) => {
    if (input.fetched !== true) await ctx.use(git.fetch());
    const dirty = await ctx.use(git.status(input.mainClone));
    return ctx.use(input.follow === true ? followed(git, input, dirty) : pinned(git, input, dirty));
  });
}
