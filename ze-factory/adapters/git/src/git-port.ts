import path from 'node:path';
import { map } from '@better-effect/core';
import { ok, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { makeDirectory, pathExists, readText, writeFile } from '@better-effect/tools-io';
import { GitError } from '@better-effect/zf-model';
import type { GitTimes } from '@better-effect/zf-model';
import { adminTools, listedAdminsOf } from './git-admin.ts';
import {
  CONFIG_LIST_ARGS,
  CONFIG_LIST_LIMIT,
  DIFF_SAFE_WORDS,
  configFindingsOf,
  refusalMessage,
} from './git-hardened.ts';
import { checkedOf, gitFailure, hardenedRaw, optionalOf, rawOf, trimmed } from './git-call.ts';
import type { GitCall, GitRaw } from './git-call.ts';
import { fetchMethods } from './git-fetch.ts';
import { remoteListOf } from './git-list.ts';
import type { ListNote } from './git-list.ts';
import { claimRefMethods } from './git-claim-ref.ts';
import { remoteTools } from './git-network.ts';
import type { GitNetwork } from './git-network.ts';
import {
  branchCountOf,
  listCommitsOf,
  mergeCheckOf,
  mergedCommitOf,
  parentsOfCommit,
} from './git-merge-check.ts';
import { commitFactsOf, snapshotCommitOf } from './git-snapshot.ts';
import { treeCommitOf } from './git-tree-commit.ts';
import { pushShaOf } from './git-push.ts';
import { careMethods } from './git-care.ts';
import { editMethods } from './git-edit.ts';
import { stageMethods } from './git-stage.ts';
import { ignoredOf, isMissingFile, linesOf, nulListOf, worktreesOf } from './git-parse.ts';
import { processReadsOf } from './git-processes.ts';
import type { Command, Environment } from '@better-effect/zf-model';
import type { Exec, GitPort, LocalBranch } from '@better-effect/zf-ports';

import {
  OPERATION_MARKS,
  RESTORE_ARGS,
  STATUS_ARGS,
  SUBMODULE_WORD,
  diffArgsOf,
  ignoredArgsOf,
  worktreeArgs,
} from './git-args.ts';

export { GIT_LIMIT_MS } from './git-call.ts';
export { GIT_FETCH_LIMIT_MS } from './git-fetch.ts';
export { GIT_LIST_LIMIT_MS, GIT_LIST_TRIES } from './git-list.ts';
export type { ListNote } from './git-list.ts';
export { GIT_PUSH_LIMIT_MS } from './git-push.ts';
const PROPOSAL_LIMIT_MS = 120_000;
export const CONFLICT_TEXT = 'CONFLICT';
export const MARK_FILE = 'run-id';
export const DEFAULT_BASE = 'origin/main';
export type { GitNetwork } from './git-network.ts';

export interface GitInput {
  readonly mainClone: string;
  readonly exec: Exec;
  readonly network?: GitNetwork;
  readonly defaultBranch?: string;
  readonly env?: Environment;
  readonly command?: Command;
  readonly lsof?: Command;
  readonly ps?: Command;
  readonly times?: GitTimes;
  readonly note?: (note: ListNote) => void;
}

export function mainCloneOf(input: {
  readonly cwd: string;
  readonly exec: Exec;
  readonly command?: Command;
  readonly env?: Environment;
}): Op<string, GitError> {
  const out = checkedOf(hardenedRaw(rawOf(input.exec, input.command ?? ['git']), input.env ?? {}));
  return map(
    out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd: input.cwd }),
    (common) => path.dirname(trimmed(common)),
  );
}

export function gitPort(input: GitInput): GitPort {
  const { mainClone } = input;
  const callMs = input.times === undefined ? undefined : input.times.callSeconds * 1000;
  const bare = hardenedRaw(rawOf(input.exec, input.command ?? ['git'], callMs), input.env ?? {});
  const bareOut = checkedOf(bare);
  const tools = adminTools({ mainClone, out: bareOut });
  const raw: GitRaw = (call) =>
    op<{ errors: GitError }>('git-pinned-raw')(async (ctx) => {
      const pinWord = call.args[0] ?? '';
      const pin =
        call.cwd === undefined || pinWord.startsWith('--git-dir=')
          ? []
          : await ctx.use(tools.pinOf(call.cwd));
      return ctx.use(bare({ ...call, args: [...pin, ...call.args] }));
    });
  const out = checkedOf(raw);
  const withPin = <A>(
    cwd: string,
    use: (pin: readonly string[]) => Op<A, GitError>,
  ): Op<A, GitError> =>
    op<{ errors: GitError }>('git-with-pin')(async (ctx) =>
      ctx.use(use(await ctx.use(tools.pinOf(cwd)))),
    );
  const findingsWith = (
    cwd: string,
    pin: readonly string[],
  ): Op<ReturnType<typeof configFindingsOf>, GitError> =>
    op<{ errors: GitError }>('git-config-findings')(async (ctx) => {
      const listing = await ctx.use(bareOut({ args: [...pin, ...CONFIG_LIST_ARGS], cwd }));
      if (listing.split('\0').length > CONFIG_LIST_LIMIT * 2) {
        return ctx.fail(gitFailure(['config-check', cwd], '', 'git-config-too-long'));
      }
      return configFindingsOf(listing);
    });
  const refuseWith = (cwd: string, pin: readonly string[], where = cwd): Op<void, GitError> =>
    op<{ errors: GitError }>('git-config-guard')(async (ctx) => {
      const first = (await ctx.use(findingsWith(cwd, pin)))[0];
      if (first === undefined) return;
      return ctx.fail(
        new GitError({
          message: refusalMessage(first, where),
          args: ['config-check', where],
          stderr: '',
        }),
      );
    });
  const configFindings: GitPort['configFindings'] = (cwd) =>
    withPin(cwd, (pin) => findingsWith(cwd, pin));
  const guard = (cwd: string): Op<void, GitError> => withPin(cwd, (pin) => refuseWith(cwd, pin));
  const checkedCall = (
    cwd: string,
    args: readonly string[],
    extra: Pick<GitCall, 'timeout' | 'network' | 'stdin'> = {},
  ): Op<string, GitError> =>
    withPin(cwd, (pin) =>
      op<{ errors: GitError }>('git-checked-call')(async (ctx) => {
        await ctx.use(refuseWith(cwd, pin));
        return ctx.use(bareOut({ args: [...pin, ...args], cwd, ...extra }));
      }),
    );
  const noop: Op<void, GitError> = async () => Promise.resolve(ok(undefined));
  const none: Op<readonly string[], GitError> = async () => Promise.resolve(ok([]));
  const optional = optionalOf(raw, (output) => output.code === 1);
  const inMain = (args: readonly string[]): Op<string, GitError> => out({ args, cwd: mainClone });
  const checkedInMain = (args: readonly string[]): Op<string, GitError> =>
    checkedCall(mainClone, args);
  const revParse: GitPort['revParse'] = (ref, cwd) =>
    map(
      optional({
        args: ['rev-parse', '--verify', '--quiet', ref.includes(':') ? ref : `${ref}^{commit}`],
        cwd: cwd ?? mainClone,
      }),
      (sha) => (sha === undefined ? undefined : trimmed(sha)),
    );
  const mergeBase: GitPort['mergeBase'] = (cwd, ref) =>
    map(optional({ args: ['merge-base', '--end-of-options', ref, 'HEAD'], cwd }), (sha) =>
      sha === undefined ? undefined : trimmed(sha),
    );
  const pinned = (cwd: string, args: readonly string[]): Op<string, GitError> => out({ args, cwd });
  const checked = (cwd: string, args: readonly string[]): Op<string, GitError> =>
    checkedCall(cwd, args);
  const worktrees: GitPort['worktrees'] = () =>
    map(inMain(['worktree', 'list', '--porcelain']), worktreesOf);
  const network = remoteTools({
    mainClone,
    network: input.network,
    env: input.env ?? {},
    raw: bare,
    guard,
  });
  const networked = {
    mainClone,
    raw,
    out,
    guard,
    remote: network.remote,
    list: remoteListOf({ mainClone, out, times: input.times, note: input.note }),
    ...(input.times === undefined ? {} : { fetchMs: input.times.fetchSeconds * 1000 }),
  };
  const { fetch, remoteHead, remoteRefs } = fetchMethods(networked);
  const localBranch: GitPort['localBranch'] = (branch) =>
    op<{ errors: GitError }>('git-local-branch')(async (ctx) => {
      const local = `refs/heads/${branch}`;
      const sha = await ctx.use(revParse(local));
      if (sha === undefined) return undefined;
      const remote = await ctx.use(revParse(`refs/remotes/origin/${branch}`));
      const base = remote === undefined ? DEFAULT_BASE : `origin/${branch}`;
      const counted = await ctx.use(inMain(['rev-list', '--count', `${base}..${local}`]));
      const checkedOut = (await ctx.use(worktrees())).find((entry) => entry.branch === branch);
      const found: LocalBranch = {
        sha,
        ownCommits: Number(trimmed(counted)),
        checkedOutAt: checkedOut?.path,
      };
      return found;
    });
  const standOn: GitPort['standOn'] = (ref) =>
    op<{ errors: GitError }>('git-stand-on')(async (ctx) => {
      await ctx.use(checkedInMain(['checkout', '--detach', ref]));
      return trimmed(await ctx.use(inMain(['rev-parse', 'HEAD'])));
    });
  const showFile: GitPort['showFile'] = (ref, file) =>
    optionalOf(raw, (output) => isMissingFile(output.stderr))({
      args: ['show', `${ref}:${file}`],
      cwd: mainClone,
    });
  const gitFileOf = (folder: string, name: string): Op<string, GitError> =>
    map(tools.adminFor(folder), (admin) => path.join(admin, name));
  const mark: GitPort['markWorktree'] = (folder, runID, instance) =>
    op<{ errors: GitError }>('git-mark-worktree')(async (ctx) => {
      const file = await ctx.use(gitFileOf(folder, MARK_FILE));
      const written = writeFile(file, `${runID}\n${instance}\n`);
      if (written.kind !== 'ok') {
        return ctx.fail(gitFailure(['mark-worktree', file], '', 'cannot write the mark'));
      }
    });
  const markLine = (folder: string, at: number): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-read-worktree-mark')(async (ctx) => {
      const read = readText(await ctx.use(gitFileOf(folder, MARK_FILE)));
      const text = read.kind === 'ok' ? trimmed(read.value.split('\n')[at] ?? '') : '';
      return text === '' ? undefined : text;
    });
  const readMark: GitPort['readWorktreeMark'] = (folder) => markLine(folder, 0);
  const readInstance: GitPort['readWorktreeInstance'] = (folder) => markLine(folder, 1);
  const processes = processReadsOf({
    mainClone,
    exec: input.exec,
    ...(input.lsof === undefined ? {} : { lsof: input.lsof }),
    ...(input.ps === undefined ? {} : { ps: input.ps }),
  });
  const readGitFile: GitPort['readGitFile'] = (folder, name) =>
    op<{ errors: GitError }>('git-read-git-file')(async (ctx) => {
      const read = readText(await ctx.use(gitFileOf(folder, name)));
      return read.kind === 'ok' ? read.value : undefined;
    });
  const writeGitFile: GitPort['writeGitFile'] = (folder, name, text) =>
    op<{ errors: GitError }>('git-write-git-file')(async (ctx) => {
      const file = await ctx.use(gitFileOf(folder, name));
      const written = writeFile(file, text);
      if (written.kind !== 'ok') {
        return ctx.fail(gitFailure(['write-git-file', file], '', 'cannot write the file'));
      }
    });
  const operationIn: GitPort['operationIn'] = (cwd) =>
    op<{ errors: GitError }>('git-operation-in')(async (ctx) => {
      const dir = await ctx.use(tools.adminFor(cwd));
      for (const name of OPERATION_MARKS) {
        const found = pathExists(path.join(dir, name));
        if (found.kind !== 'ok') {
          return ctx.fail(gitFailure(['operation-in', dir], '', `cannot check ${name}`));
        }
        if (found.value) return name;
      }
      return undefined;
    });
  const merge: GitPort['merge'] = (cwd, ref, mode) =>
    op<{ errors: GitError }>('git-merge')(async (ctx) => {
      const flags = {
        'ff-only': ['--ff-only'],
        'no-commit-no-ff': ['--no-commit', '--no-ff'],
      }[mode];
      const args = ['merge', ...flags, ref];
      const pin = await ctx.use(tools.pinOf(cwd));
      await ctx.use(refuseWith(cwd, pin));
      const output = await ctx.use(bare({ args: [...pin, ...args], cwd }));
      if (output.code === 0) return 'merged';
      const text = `${output.stdout}\n${output.stderr}`;
      return text.includes(CONFLICT_TEXT)
        ? 'conflict'
        : ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
    });
  return {
    fetch,
    revParse,
    mergeBase,
    worktrees,
    localBranch,
    standOn,
    showFile,
    merge,
    markWorktree: mark,
    readWorktreeMark: readMark,
    readWorktreeInstance: readInstance,
    ...processes,
    commonDir: (cwd) =>
      map(
        bareOut({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd }),
        trimmed,
      ),
    status: (cwd) => map(checked(cwd, [...STATUS_ARGS]), linesOf),
    ignored: (cwd) => map(checked(cwd, [...STATUS_ARGS, '--ignored']), ignoredOf),
    ignoredIn: (cwd, paths, folded = false) =>
      paths.length === 0 ? none : map(checked(cwd, ignoredArgsOf(paths, folded)), nulListOf),
    strayStatus: (cwd) =>
      checked(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all', SUBMODULE_WORD]),
    diffCached: (cwd, paths = []) => checked(cwd, diffArgsOf(true, paths)),
    diffWorking: (cwd, paths = []) => checked(cwd, diffArgsOf(false, paths)),
    operationIn,
    adminDir: tools.adminOf,
    adminDirs: () => map(tools.commonOf(), listedAdminsOf),
    ...stageMethods({
      out: bareOut,
      raw: bare,
      tools,
      guard: refuseWith,
      diffWords: diffArgsOf(true, []),
    }),
    ...editMethods({ checked }),
    configFindings,
    pushSha: pushShaOf({
      mainClone,
      raw,
      out,
      guard,
      remote: network.remote,
      ...(input.times === undefined ? {} : { pushMs: input.times.pushMinutes * 60_000 }),
      ...(input.defaultBranch === undefined ? {} : { defaultBranch: input.defaultBranch }),
    }),
    mergeCheck: mergeCheckOf({ mainClone, raw, guard }),
    listCommits: listCommitsOf(out),
    parentsOf: parentsOfCommit(out),
    branchCount: branchCountOf(out, mainClone),
    ...careMethods({
      checked: (args, extra) => checkedCall(mainClone, args, extra),
      defaultBranch: input.defaultBranch,
    }),
    snapshotCommit: snapshotCommitOf({ out, checked }),
    commitFacts: commitFactsOf(out),
    treeCommit: treeCommitOf({ mainClone, raw, out, guard, commonOf: tools.commonOf }),
    mergedCommit: mergedCommitOf({ mainClone, raw, out, guard }),
    readGitFile,
    writeGitFile,
    applyPatch: (cwd, patch, reverse, whitespace = 'error') =>
      map(
        checkedCall(
          cwd,
          [
            'apply',
            '--index',
            `--whitespace=${whitespace}`,
            ...(reverse === true ? ['-R'] : []),
            '-',
          ],
          {
            stdin: patch,
            timeout: PROPOSAL_LIMIT_MS,
          },
        ),
        () => undefined,
      ),
    commitStaged: (cwd, message) =>
      map(
        checkedCall(cwd, ['commit', '--no-gpg-sign', '-m', message], {
          timeout: PROPOSAL_LIMIT_MS,
        }),
        () => undefined,
      ),
    restorePaths: (cwd, paths) =>
      paths.length === 0 ? noop : map(checked(cwd, [...RESTORE_ARGS, ...paths]), () => undefined),
    head: (cwd) => map(pinned(cwd, ['rev-parse', 'HEAD']), trimmed),
    changedFiles: (from, to, paths) =>
      map(
        checkedInMain([
          'diff',
          ...DIFF_SAFE_WORDS,
          '--no-renames',
          '--name-only',
          from,
          to,
          ...(paths.length === 0 ? [] : ['--', ...paths]),
        ]),
        linesOf,
      ),
    diff: (cwd, range, namesOnly) =>
      checked(cwd, [
        'diff',
        ...DIFF_SAFE_WORDS,
        SUBMODULE_WORD,
        ...(namesOnly ? ['--name-only'] : []),
        range,
      ]),
    remoteHead,
    remoteRefs,
    ...claimRefMethods(networked),
    addWorktree: (added) => map(checkedInMain(worktreeArgs(added)), () => undefined),
    removeWorktree: (folder, force) =>
      op<{ errors: GitError }>('git-remove-worktree')(async (ctx) => {
        const own = await ctx.use(settle(tools.pinOf(folder)));
        if (own.kind === 'ok') await ctx.use(refuseWith(mainClone, own.value, folder));
        await ctx.use(checkedInMain(['worktree', 'remove', ...(force ? ['--force'] : []), folder]));
        tools.forget(folder);
      }),
    moveWorktree: (from, to) =>
      op<{ errors: GitError }>('git-move-worktree')(async (ctx) => {
        const taken = pathExists(to);
        if (!path.isAbsolute(from) || !path.isAbsolute(to) || taken.kind !== 'ok' || taken.value) {
          const why = 'the paths must be absolute and the target must not exist';
          return ctx.fail(gitFailure(['worktree', 'move', from, to], '', why));
        }
        const own = await ctx.use(settle(tools.pinOf(from)));
        if (own.kind === 'ok') await ctx.use(refuseWith(mainClone, own.value, from));
        if (makeDirectory(path.dirname(to)).kind !== 'ok') {
          return ctx.fail(gitFailure(['worktree', 'move', from, to], '', 'cannot make the folder'));
        }
        await ctx.use(checkedInMain(['worktree', 'move', from, to]));
        tools.forget(from);
      }),
    countCommits: (cwd, range) =>
      map(out({ args: ['rev-list', '--count', range], cwd }), (count) => Number(trimmed(count))),
    log: (cwd, range) =>
      map(out({ args: ['log', '--oneline', '--no-decorate', range], cwd }), linesOf),
    ownCommits: (cwd, base) =>
      map(out({ args: ['rev-list', '--reverse', '--no-merges', `${base}..HEAD`], cwd }), linesOf),
  };
}
