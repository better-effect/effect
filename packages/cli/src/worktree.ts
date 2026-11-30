import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

function failure(step: string, output: string): Error {
  return new Error(`${step} failed: ${output.trim()}`);
}

/** Adds a git worktree of HEAD in a temp directory and installs it with the frozen lockfile; the caller removes it. */
export async function addBeforeWorktree(cwd: string, ports: Ports): Promise<Worktree> {
  const path = join(tmpdir(), `be-before-${randomUUID()}`);
  const gitSha = await ports.git.headSha(cwd);
  const add = await ports.exec.run('git', ['worktree', 'add', '--detach', path, 'HEAD'], cwd);
  if (add.code !== 0) throw failure('git worktree add', `${add.stderr}${add.stdout}`);
  const install = await frozenInstall(cwd, ports);
  const result = await ports.exec.run(install.command, install.args, path);
  if (result.code !== 0) {
    await removeWorktree(cwd, path, ports);
    throw failure(
      `${install.command} ${install.args.join(' ')}`,
      `${result.stderr}${result.stdout}`,
    );
  }
  return { path, gitSha };
}

/** Removes a worktree made by `addBeforeWorktree`; a failure is ignored (the temp directory is disposable). */
export async function removeWorktree(cwd: string, path: string, ports: Ports): Promise<void> {
  try {
    await ports.exec.run('git', ['worktree', 'remove', '--force', path], cwd);
  } catch {
    // nothing to restore: the directory lives in the temp folder
  }
}
