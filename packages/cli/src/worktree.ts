import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

interface InstallCommand {
  readonly command: string;
  readonly args: readonly string[];
}

/** The install command that refuses to change the lockfile, chosen from the lockfile of the project. */
export async function frozenInstall(cwd: string, ports: Ports): Promise<InstallCommand> {
  const has = (name: string): Promise<boolean> => ports.fs.exists(join(cwd, name));
  if (await has('package-lock.json')) return { command: 'npm', args: ['ci'] };
  if (await has('yarn.lock')) {
    const berry = await has('.yarnrc.yml');
    return { command: 'yarn', args: ['install', berry ? '--immutable' : '--frozen-lockfile'] };
  }
  if ((await has('bun.lock')) || (await has('bun.lockb'))) {
    return { command: 'bun', args: ['install', '--frozen-lockfile'] };
  }
  return { command: 'pnpm', args: ['install', '--frozen-lockfile'] };
}

const WorktreeBase: NamedErrorConstructor<'WorktreeError'> = Object.freeze(
  NamedError('WorktreeError'),
);

export class WorktreeError extends WorktreeBase<{
  readonly message: string;
  readonly step: string;
  readonly code: number;
}> {}

function failure(step: string, code: number, output: string): WorktreeError {
  return new WorktreeError({ message: `${step} failed: ${output.trim()}`, step, code });
}

/** The before side plus the root of the git worktree it lives in (the project may be a subdirectory of it). */
export interface BeforeWorktree extends Worktree {
  /** Absolute path of the git worktree root; this is what `removeWorktree` removes. */
  readonly root: string;
}

/** The project path relative to the git root, e.g. `lambda/router/`; empty at the root. */
async function projectPrefix(cwd: string, ports: Ports): Promise<string> {
  const result = await ports.exec.run('git', ['rev-parse', '--show-prefix'], cwd);
  if (result.code !== 0) {
    throw failure('git rev-parse --show-prefix', result.code, `${result.stderr}${result.stdout}`);
  }
  return result.stdout.trim().replace(/\/+$/, '');
}

/** The temp directory with symlinks resolved (macOS `/var` is `/private/var`), so tools that report real paths match it. */
async function realTmpdir(ports: Ports): Promise<string> {
  try {
    return (await ports.fs.realpath?.(tmpdir())) ?? tmpdir();
  } catch {
    return tmpdir();
  }
}

/**
 * Adds a git worktree of HEAD in a temp directory and installs it with the frozen lockfile; the caller
 * removes `root`. When the project is a subdirectory of the git root, `path` is that same subdirectory
 * inside the worktree, so the install and every measure run where `package.json` is.
 */
export async function addBeforeWorktree(cwd: string, ports: Ports): Promise<BeforeWorktree> {
  const prefix = await projectPrefix(cwd, ports);
  const root = join(await realTmpdir(ports), `be-before-${randomUUID()}`);
  const path = prefix === '' ? root : join(root, prefix);
  const gitSha = await ports.git.headSha(cwd);
  const add = await ports.exec.run('git', ['worktree', 'add', '--detach', root, 'HEAD'], cwd);
  if (add.code !== 0) throw failure('git worktree add', add.code, `${add.stderr}${add.stdout}`);
  const install = await frozenInstall(cwd, ports);
  const result = await ports.exec.run(install.command, install.args, path);
  if (result.code !== 0) {
    await removeWorktree(cwd, root, ports);
    throw failure(
      `${install.command} ${install.args.join(' ')}`,
      result.code,
      `${result.stderr}${result.stdout}`,
    );
  }
  return { path, gitSha, root };
}

/** Removes the worktree root made by `addBeforeWorktree`; a failure is ignored (the temp directory is disposable). */
export async function removeWorktree(cwd: string, path: string, ports: Ports): Promise<void> {
  try {
    await ports.exec.run('git', ['worktree', 'remove', '--force', path], cwd);
  } catch {
    // nothing to restore: the directory lives in the temp folder
  }
}
