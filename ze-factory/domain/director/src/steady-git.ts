import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, hostFaultText, isHostFault, isLockFault } from '@better-effect/zf-model';
import type { FaultsConfig, GitError } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';

const SECOND_MS = 1000;

export interface HostWatch {
  readonly note: (why: string) => void;
  readonly tired: () => boolean;
  readonly take: () => string | undefined;
}

export function newHostWatch(): HostWatch {
  let seen: string | undefined;
  return {
    note: (why) => {
      seen ??= why;
    },
    tired: () => seen !== undefined,
    take: () => {
      const why = seen;
      seen = undefined;
      return why;
    },
  };
}

export function hostWaitsOf(faults: FaultsConfig | undefined): readonly number[] {
  return (faults?.retryWaitsSeconds ?? []).map((seconds) => seconds * SECOND_MS);
}

export interface SteadyInput {
  readonly waitsMs: readonly number[];
  readonly watch: HostWatch;
  readonly log: Log;
  readonly slot?: string;
}

type Method<I extends readonly unknown[], A> = (...args: I) => Op<A, GitError>;

export function steadyGit(git: GitPort, input: SteadyInput): GitPort {
  const { waitsMs, watch, log, slot } = input;
  const again = <I extends readonly unknown[], A>(
    name: keyof GitPort,
    method: Method<I, A>,
    passing: (text: string) => boolean,
  ): Method<I, A> => {
    return (...args) =>
      op<{ errors: GitError }>('steady-git')(async (ctx) => {
        for (let at = 0; ; at += 1) {
          const read = await ctx.use(attempt(method(...args)));
          if (read.kind === 'ok') return read.value;
          const { message, stderr } = read.error;
          const text = `${message}\n${stderr}`;
          if (!isHostFault(text)) return ctx.fail(read.error);
          const wait = watch.tired() ? undefined : waitsMs[at];
          const why = hostFaultText(message);
          if (!passing(text) || wait === undefined) {
            watch.note(why);
            return ctx.fail(read.error);
          }
          log.event({
            ...(slot === undefined ? {} : { slot }),
            event: 'infra-retry',
            detail: { call: name, waitMs: wait, why },
          });
          await ctx.sleep(wait);
        }
      });
  };
  const read = <I extends readonly unknown[], A>(
    name: keyof GitPort,
    method: Method<I, A>,
  ): Method<I, A> => again(name, method, isHostFault);
  const write = <I extends readonly unknown[], A>(
    name: keyof GitPort,
    method: Method<I, A>,
  ): Method<I, A> => again(name, method, isLockFault);
  return {
    ...git,
    status: read('status', git.status),
    ignored: read('ignored', git.ignored),
    head: read('head', git.head),
    revParse: read('revParse', git.revParse),
    mergeBase: read('mergeBase', git.mergeBase),
    showFile: read('showFile', git.showFile),
    changedFiles: read('changedFiles', git.changedFiles),
    changedPaths: read('changedPaths', git.changedPaths),
    stagedPaths: read('stagedPaths', git.stagedPaths),
    diff: read('diff', git.diff),
    worktrees: read('worktrees', git.worktrees),
    countCommits: read('countCommits', git.countCommits),
    ownCommits: read('ownCommits', git.ownCommits),
    listCommits: read('listCommits', git.listCommits),
    parentsOf: read('parentsOf', git.parentsOf),
    mergeCheck: read('mergeCheck', git.mergeCheck),
    operationIn: read('operationIn', git.operationIn),
    readWorktreeMark: read('readWorktreeMark', git.readWorktreeMark),
    processesIn: read('processesIn', git.processesIn),
    stagePaths: write('stagePaths', git.stagePaths),
    restoreUnstaged: write('restoreUnstaged', git.restoreUnstaged),
    commitStaged: write('commitStaged', git.commitStaged),
    applyPatch: write('applyPatch', git.applyPatch),
    addWorktree: write('addWorktree', git.addWorktree),
    removeWorktree: write('removeWorktree', git.removeWorktree),
  };
}

export function steadyFor(
  git: GitPort,
  faults: FaultsConfig | undefined,
  log: Log,
  slot?: string,
): GitPort {
  if (faults === undefined) return git;
  return steadyGit(git, {
    waitsMs: hostWaitsOf(faults),
    watch: newHostWatch(),
    log,
    ...(slot === undefined ? {} : { slot }),
  });
}
