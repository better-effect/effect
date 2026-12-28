import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, BAD_COMMIT_VARIABLE, DRY_START_PROBLEM } from '@better-effect/zf-model';
import type { GitError, SerialLock } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec, GitPort } from '@better-effect/zf-ports';
import type { WiringContext } from './loop-context.ts';

export const CHECK_FOLDER = 'self-update-check';
export const CHECK_INSTALL_MS = 1_200_000;
export const CHECK_START_MS = 300_000;
export const CHECK_REMOVE_MS = 300_000;
export const BAD_COMMIT_PROBLEM =
  'the supervisor already went back from this commit, because its starts failed';
const TEXT_LIMIT = 300;
const LINES_SHOWN = 5;

const INSTALL_ARGS: readonly string[] = Object.freeze([
  'install',
  '--frozen-lockfile',
  '--prefer-offline',
  '--ignore-scripts',
]);
const START_ARGS: readonly string[] = Object.freeze(['contribute', '--dry-start']);

export interface CodeCheck {
  readonly sha: string | undefined;
  readonly problems: readonly string[];
}

export interface CodeCheckPorts {
  readonly git: Pick<GitPort, 'revParse' | 'worktrees' | 'addWorktree' | 'removeWorktree'>;
  readonly exec: Exec;
  readonly lock: SerialLock;
  readonly folder: string;
  readonly baseRef: string;
  readonly bad?: string | undefined;
}

interface Command {
  readonly name: string;
  readonly args: readonly string[];
  readonly timeout: number;
}

const COMMANDS: readonly Command[] = Object.freeze([
  Object.freeze({
    name: 'pnpm install of the new code',
    args: INSTALL_ARGS,
    timeout: CHECK_INSTALL_MS,
  }),
  Object.freeze({
    name: 'the dry start of the new code',
    args: START_ARGS,
    timeout: CHECK_START_MS,
  }),
]);

function linesOf(text: string): readonly string[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function namedProblems(output: string): readonly string[] {
  return linesOf(output)
    .filter((line) => line.startsWith(DRY_START_PROBLEM))
    .slice(0, LINES_SHOWN)
    .map((line) => line.slice(DRY_START_PROBLEM.length, DRY_START_PROBLEM.length + TEXT_LIMIT));
}

function problemsOf(ports: CodeCheckPorts, command: Command): Op<readonly string[]> {
  return op('self-update-command')(async (ctx) => {
    const { name, args, timeout } = command;
    const ran = await ctx.use(
      ranOf(ports.exec({ command: 'pnpm', args, cwd: ports.folder, timeout })),
    );
    if (ran.kind === 'error') return [`${name} failed: ${ran.text.slice(0, TEXT_LIMIT)}`];
    const { code, stdout, stderr } = ran.output;
    if (code === 0) return [];
    const named = namedProblems(stdout);
    if (named.length > 0) return named;
    const last = linesOf(`${stdout}\n${stderr}`).slice(-LINES_SHOWN).join(' | ');
    return [`${name} ended with code ${String(code)}: ${last.slice(-TEXT_LIMIT)}`];
  });
}

function dropped(ports: CodeCheckPorts): Op<void, GitError> {
  return op<{ errors: GitError }>('self-update-drop')(async (ctx) => {
    const trees = await ctx.use(ports.git.worktrees());
    if (trees.every((tree) => tree.path !== ports.folder)) return;
    await ctx.use(ports.git.removeWorktree(ports.folder, true));
  });
}

function cleared(ports: CodeCheckPorts): Op<void, GitError> {
  return op<{ errors: GitError }>('self-update-clear')(async (ctx) => {
    const args = ['-rf', '--', ports.folder];
    await ctx.use(ranOf(ports.exec({ command: 'rm', args, timeout: CHECK_REMOVE_MS })));
    await ctx.use(ports.lock.run(dropped(ports)));
  });
}

function added(ports: CodeCheckPorts, sha: string): Op<void, GitError> {
  return op<{ errors: GitError }>('self-update-add')(async (ctx) => {
    await ctx.use(ports.git.addWorktree({ kind: 'detached', path: ports.folder, commitish: sha }));
  });
}

function placed(ports: CodeCheckPorts, sha: string): Op<void, GitError> {
  return op<{ errors: GitError }>('self-update-place')(async (ctx) => {
    await ctx.use(cleared(ports));
    await ctx.use(ports.lock.run(added(ports, sha)));
  });
}

export function checkNewCode(ports: CodeCheckPorts): Op<CodeCheck> {
  return op('self-update-check')(async (ctx) => {
    const { baseRef, git } = ports;
    const read = await ctx.use(attemptGit(git.revParse(baseRef)));
    const sha = read.ok ? read.value : undefined;
    if (sha === undefined) {
      return { sha, problems: [read.ok ? `${baseRef} names no commit` : read.detail] };
    }
    if (sha === ports.bad) return { sha, problems: [BAD_COMMIT_PROBLEM] };
    const made = await ctx.use(attemptGit(placed(ports, sha)));
    if (!made.ok) return { sha, problems: [`the new code has no worktree: ${made.detail}`] };
    let problems: readonly string[] = [];
    for (const command of COMMANDS) {
      if (problems.length === 0) problems = await ctx.use(problemsOf(ports, command));
    }
    await ctx.use(attemptGit(cleared(ports)));
    return { sha, problems };
  });
}

export function codeCheckOf(c: WiringContext): () => Op<CodeCheck> {
  const { mainClone, config, flags } = c.plan;
  return () =>
    checkNewCode({
      git: c.git,
      exec: c.deps.exec,
      lock: c.lock,
      folder: `${mainClone}/${config.worktreesFolder}/${CHECK_FOLDER}`,
      baseRef: flags.baseRef,
      bad: c.deps.env[BAD_COMMIT_VARIABLE],
    });
}
