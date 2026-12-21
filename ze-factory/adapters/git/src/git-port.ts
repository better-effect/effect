import path from 'node:path';
import { map } from '@better-effect/core';
import { asResult, causeOf, ok, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import {
  pathExists,
  readText,
  REPOSITORY_LOCAL_VARIABLES,
  writeFile,
} from '@better-effect/tools-io';
import { GitError } from '@better-effect/zf-model';
import {
  firstColumn,
  ignoredOf,
  isMissingFile,
  linesOf,
  processesOf,
  sourceOf,
  worktreesOf,
} from './git-parse.ts';
import type { Command, Environment } from '@better-effect/zf-model';
import { GIT_NO_FSMONITOR, GIT_NO_HOOKS } from '@better-effect/zf-ports';
import type {
  Exec,
  ExecOutput,
  GitPort,
  LocalBranch,
  ProcessEntry,
  WorktreeAdd,
} from '@better-effect/zf-ports';

export const GIT_LIMIT_MS = 60_000;
export const GIT_FETCH_LIMIT_MS = 120_000;
export const GIT_PUSH_LIMIT_MS = 1_800_000;
export const FETCH_RETRIES = 2;
export const FETCH_RETRY_WAIT_MS = 200;
export const LOCK_TEXT = 'cannot lock ref';
export const CONFLICT_TEXT = 'CONFLICT';
export const MARK_FILE = 'run-id';
export const DEFAULT_BASE = 'origin/main';
export const NO_HOOKS: readonly string[] = GIT_NO_HOOKS;
export const NO_FSMONITOR: readonly string[] = GIT_NO_FSMONITOR;
export const STATUS_ARGS: readonly string[] = Object.freeze([
  ...NO_FSMONITOR,
  'status',
  '--porcelain',
  '--untracked-files=normal',
]);
export const RESTORE_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'restore',
  '--source=HEAD',
  '--staged',
  '--worktree',
  '--',
]);

export const OPERATION_MARKS: readonly string[] = Object.freeze([
  'MERGE_HEAD',
  'REBASE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'BISECT_LOG',
  'rebase-merge',
  'rebase-apply',
]);
export const DIFF_ARGS: readonly string[] = Object.freeze([
  ...NO_FSMONITOR,
  '-c',
  'core.quotePath=false',
  '--literal-pathspecs',
  'diff',
]);
export const DIFF_WORDS: readonly string[] = Object.freeze([
  '--binary',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--full-index',
]);

function diffArgsOf(staged: boolean, paths: readonly string[]): readonly string[] {
  return [
    ...DIFF_ARGS,
    ...(staged ? ['--cached'] : []),
    ...DIFF_WORDS,
    ...(paths.length === 0 ? [] : ['--', ...paths]),
  ];
}

export interface GitInput {
  readonly mainClone: string;
  readonly exec: Exec;
  readonly command?: Command;
  readonly lsof?: Command;
  readonly ps?: Command;
}

interface GitCall {
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly timeout?: number;
}

type GitRaw = (call: GitCall) => Op<ExecOutput, GitError>;
type GitOut = (call: GitCall) => Op<string, GitError>;

const LOCAL_ENVIRONMENT: Environment = Object.freeze(
  Object.fromEntries(REPOSITORY_LOCAL_VARIABLES.map((name) => [name, undefined])),
);

function gitFailure(args: readonly string[], stderr: string, fallback: string): GitError {
  const line = stderr.trim().split('\n')[0] ?? '';
  const message = `git ${args.join(' ')}: ${line === '' ? fallback : line}`;
  return new GitError({ message, args, stderr });
}

function rawOf(exec: Exec, command: Command): GitRaw {
  const [program = '', ...fixed] = command;
  return (call) =>
    op<{ errors: GitError }>('git-call')(async (ctx) => {
      const args = [...fixed, ...call.args];
      const result = await ctx.use(
        asResult(
          exec({
            command: program,
            args,
            ...(call.cwd === undefined ? {} : { cwd: call.cwd }),
            env: { ...LOCAL_ENVIRONMENT, ...call.env },
            timeout: call.timeout ?? GIT_LIMIT_MS,
          }),
        ),
      );
      if (result.kind === 'ok') return result.value;
      if (result.kind !== 'failure') return panic(causeOf(result));
      return ctx.fail(gitFailure(call.args, '', errorMessage(result.error)));
    });
}

function checkedOf(raw: GitRaw): GitOut {
  return (call) =>
    op<{ errors: GitError }>('git-checked')(async (ctx) => {
      const output = await ctx.use(raw(call));
      return output.code === 0
        ? output.stdout
        : ctx.fail(gitFailure(call.args, output.stderr, `exit ${String(output.code)}`));
    });
}

function optionalOf(raw: GitRaw, missing: (output: ExecOutput) => boolean) {
  return (call: GitCall): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-optional')(async (ctx) => {
      const output = await ctx.use(raw(call));
      if (output.code === 0) return output.stdout;
      return missing(output)
        ? undefined
        : ctx.fail(gitFailure(call.args, output.stderr, `exit ${String(output.code)}`));
    });
}

function lsofFound(output: ExecOutput): boolean {
  return output.stdout.trim() !== '' || output.stderr.trim() === '';
}

function trimmed(output: string): string {
  return output.trim();
}

function worktreeArgs(input: WorktreeAdd): readonly string[] {
  switch (input.kind) {
    case 'new-branch':
      return [...NO_HOOKS, 'worktree', 'add', '-b', input.branch, input.path, input.base];
    case 'branch':
      return [...NO_HOOKS, 'worktree', 'add', input.path, input.branch];
    case 'detached':
      return [...NO_HOOKS, 'worktree', 'add', '--detach', input.path, input.commitish];
    default:
      return input satisfies never;
  }
}

function gitFileOf(out: GitOut, folder: string, name: string): Op<string, GitError> {
  return map(out({ args: ['rev-parse', '--git-path', name], cwd: folder }), (printed) =>
    path.resolve(folder, trimmed(printed)),
  );
}

function markFileOf(out: GitOut, folder: string): Op<string, GitError> {
  return gitFileOf(out, folder, MARK_FILE);
}

export function mainCloneOf(input: {
  readonly cwd: string;
  readonly exec: Exec;
  readonly command?: Command;
}): Op<string, GitError> {
  const out = checkedOf(rawOf(input.exec, input.command ?? ['git']));
  return map(
    out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd: input.cwd }),
    (common) => path.dirname(trimmed(common)),
  );
}

export function gitPort(input: GitInput): GitPort {
  const { mainClone } = input;
  const raw = rawOf(input.exec, input.command ?? ['git']);
  const out = checkedOf(raw);
  const noop: Op<void, GitError> = async () => Promise.resolve(ok(undefined));
  const optional = optionalOf(raw, (output) => output.code === 1);
  const inMain = (args: readonly string[]): Op<string, GitError> => out({ args, cwd: mainClone });
  const revParse: GitPort['revParse'] = (ref, cwd) =>
    map(
      optional({
        args: ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
        cwd: cwd ?? mainClone,
      }),
      (sha) => (sha === undefined ? undefined : trimmed(sha)),
    );
  const worktrees: GitPort['worktrees'] = () =>
    map(inMain(['worktree', 'list', '--porcelain']), worktreesOf);
  const fetch: GitPort['fetch'] = (refspec) =>
    op<{ errors: GitError }>('git-fetch')(async (ctx) => {
      const args = ['fetch', '--prune', 'origin', ...(refspec === undefined ? [] : [refspec])];
      for (let attempt = 0; ; attempt += 1) {
        const output = await ctx.use(raw({ args, cwd: mainClone, timeout: GIT_FETCH_LIMIT_MS }));
        if (output.code === 0) return;
        const locked = output.stderr.includes(LOCK_TEXT);
        if (!locked || attempt >= FETCH_RETRIES) {
          return ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
        }
        await ctx.sleep(FETCH_RETRY_WAIT_MS * (attempt + 1));
      }
    });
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
      await ctx.use(inMain([...NO_HOOKS, 'checkout', '--detach', ref]));
      return trimmed(await ctx.use(inMain(['rev-parse', 'HEAD'])));
    });
  const showFile: GitPort['showFile'] = (ref, file) =>
    optionalOf(raw, (output) => isMissingFile(output.stderr))({
      args: ['show', `${ref}:${file}`],
      cwd: mainClone,
    });
  const mark: GitPort['markWorktree'] = (folder, runID, instance) =>
    op<{ errors: GitError }>('git-mark-worktree')(async (ctx) => {
      const file = await ctx.use(markFileOf(out, folder));
      const written = writeFile(file, `${runID}\n${instance}\n`);
      if (written.kind !== 'ok') {
        return ctx.fail(gitFailure(['mark-worktree', file], '', 'cannot write the mark'));
      }
    });
  const markLine = (folder: string, at: number): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-read-worktree-mark')(async (ctx) => {
      const read = readText(await ctx.use(markFileOf(out, folder)));
      const text = read.kind === 'ok' ? trimmed(read.value.split('\n')[at] ?? '') : '';
      return text === '' ? undefined : text;
    });
  const readMark: GitPort['readWorktreeMark'] = (folder) => markLine(folder, 0);
  const readInstance: GitPort['readWorktreeInstance'] = (folder) => markLine(folder, 1);
  const argsOf = (entry: ProcessEntry): Op<ProcessEntry | undefined, GitError> =>
    op<{ errors: GitError }>('git-process-args')(async (ctx) => {
      const reader = rawOf(input.exec, input.ps ?? ['ps']);
      const output = await ctx.use(
        reader({ args: ['-o', 'args=', '-p', String(entry.pid)], cwd: mainClone }),
      );
      const line = trimmed(output.stdout);
      if (output.code === 0 && line !== '') return { pid: entry.pid, command: line };
      return output.code === 1 && line === '' ? undefined : entry;
    });
  const processesIn: GitPort['processesIn'] = (folder) =>
    op<{ errors: GitError }>('git-processes-in')(async (ctx) => {
      const lister = rawOf(input.exec, input.lsof ?? ['lsof']);
      const call = { args: ['-d', 'cwd'], cwd: mainClone };
      const output = await ctx.use(lister(call));
      const listed = output.code === 0 || (output.code === 1 && lsofFound(output));
      if (!listed) {
        return ctx.fail(gitFailure(call.args, output.stderr, `lsof exit ${String(output.code)}`));
      }
      const found: ProcessEntry[] = [];
      for (const entry of processesOf(output.stdout, folder)) {
        const line = await ctx.use(argsOf(entry));
        if (line !== undefined) found.push(line);
      }
      return found;
    });
  const readGitFile: GitPort['readGitFile'] = (folder, name) =>
    op<{ errors: GitError }>('git-read-git-file')(async (ctx) => {
      const read = readText(await ctx.use(gitFileOf(out, folder, name)));
      return read.kind === 'ok' ? read.value : undefined;
    });
  const writeGitFile: GitPort['writeGitFile'] = (folder, name, text) =>
    op<{ errors: GitError }>('git-write-git-file')(async (ctx) => {
      const file = await ctx.use(gitFileOf(out, folder, name));
      const written = writeFile(file, text);
      if (written.kind !== 'ok') {
        return ctx.fail(gitFailure(['write-git-file', file], '', 'cannot write the file'));
      }
    });
  const operationIn: GitPort['operationIn'] = (cwd) =>
    op<{ errors: GitError }>('git-operation-in')(async (ctx) => {
      const printed = await ctx.use(
        out({ args: ['rev-parse', '--path-format=absolute', '--git-dir'], cwd }),
      );
      const dir = trimmed(printed);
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
        'no-edit': ['--no-edit'],
        'no-commit-no-ff': ['--no-commit', '--no-ff'],
      }[mode];
      const args = [...NO_HOOKS, 'merge', ...flags, ref];
      const output = await ctx.use(raw({ args, cwd }));
      if (output.code === 0) return 'merged';
      const text = `${output.stdout}\n${output.stderr}`;
      return text.includes(CONFLICT_TEXT)
        ? 'conflict'
        : ctx.fail(gitFailure(args, output.stderr, `exit ${String(output.code)}`));
    });
  const push: GitPort['push'] = (cwd, refspec, env) =>
    op<{ errors: GitError }>('git-push')(async (ctx) => {
      await ctx.use(
        out({
          args: [...NO_HOOKS, 'push', 'origin', refspec],
          cwd,
          env,
          timeout: GIT_PUSH_LIMIT_MS,
        }),
      );
      return trimmed(await ctx.use(out({ args: ['rev-parse', sourceOf(refspec)], cwd })));
    });

  return {
    fetch,
    revParse,
    worktrees,
    localBranch,
    standOn,
    showFile,
    merge,
    push,
    markWorktree: mark,
    readWorktreeMark: readMark,
    readWorktreeInstance: readInstance,
    processesIn,
    commonDir: (cwd) =>
      map(out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd }), trimmed),
    status: (cwd) => map(out({ args: [...STATUS_ARGS], cwd }), linesOf),
    ignored: (cwd) => map(out({ args: [...STATUS_ARGS, '--ignored'], cwd }), ignoredOf),
    strayStatus: (cwd) =>
      out({ args: ['status', '--porcelain=v1', '-z', '--untracked-files=all'], cwd }),
    diffCached: (cwd, paths = []) => out({ args: diffArgsOf(true, paths), cwd }),
    diffWorking: (cwd, paths = []) => out({ args: diffArgsOf(false, paths), cwd }),
    operationIn,
    stageAll: (cwd) =>
      map(out({ args: [...NO_HOOKS, ...NO_FSMONITOR, 'add', '-A'], cwd }), () => undefined),
    diffCachedRaw: (cwd) =>
      out({ args: [...NO_FSMONITOR, 'diff', '--cached', '--raw', '--no-renames', 'HEAD'], cwd }),
    writePatch: (cwd, file) =>
      map(
        out({
          args: [...diffArgsOf(true, []), 'HEAD', `--output=${file}`],
          cwd,
        }),
        () => undefined,
      ),
    checkPatchApplied: (cwd, file) =>
      map(
        out({
          args: [...NO_FSMONITOR, 'apply', '--check', '--reverse', '--cached', file],
          cwd,
        }),
        () => undefined,
      ),
    readGitFile,
    writeGitFile,
    restorePaths: (cwd, paths) =>
      paths.length === 0
        ? noop
        : map(out({ args: [...RESTORE_ARGS, ...paths], cwd }), () => undefined),
    head: (cwd) => map(out({ args: ['rev-parse', 'HEAD'], cwd }), trimmed),
    changedFiles: (from, to, paths) =>
      map(
        inMain(['diff', '--name-only', from, to, ...(paths.length === 0 ? [] : ['--', ...paths])]),
        linesOf,
      ),
    diff: (cwd, range, namesOnly) =>
      out({ args: ['diff', ...(namesOnly ? ['--name-only'] : []), range], cwd }),
    remoteHead: (branch) =>
      map(inMain(['ls-remote', 'origin', `refs/heads/${branch}`]), firstColumn),
    addWorktree: (added) => map(inMain(worktreeArgs(added)), () => undefined),
    removeWorktree: (folder, force) =>
      map(inMain(['worktree', 'remove', ...(force ? ['--force'] : []), folder]), () => undefined),
    abortMerge: (cwd) => map(out({ args: ['merge', '--abort'], cwd }), () => undefined),
    countCommits: (cwd, range) =>
      map(out({ args: ['rev-list', '--count', range], cwd }), (count) => Number(trimmed(count))),
    log: (cwd, range) =>
      map(out({ args: ['log', '--oneline', '--no-decorate', range], cwd }), linesOf),
    ownCommits: (cwd, base) =>
      map(out({ args: ['rev-list', '--reverse', '--no-merges', `${base}..HEAD`], cwd }), linesOf),
  };
}
