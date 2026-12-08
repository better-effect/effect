import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { refuse } from './airlocks/refuse.ts';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

interface InstallCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export async function frozenInstall(cwd: string, ports: Ports): Promise<InstallCommand> {
  const has = async (name: string): Promise<boolean> => ports.fs.exists(join(cwd, name));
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

export interface BeforeWorktree extends Worktree {
  readonly root: string;
}

async function projectPrefix(cwd: string, ports: Ports): Promise<string> {
  const result = await ports.exec.run('git', ['rev-parse', '--show-prefix'], cwd);
  if (result.code !== 0) {
    return refuse(
      failure('git rev-parse --show-prefix', result.code, `${result.stderr}${result.stdout}`),
    );
  }
  return result.stdout.trim().replace(/\/+$/, '');
}

async function realTmpdir(ports: Ports): Promise<string> {
  const resolved = await attempt(async () => ports.fs.realpath?.(tmpdir()));
  return (resolved.ok ? resolved.value : undefined) ?? tmpdir();
}

export async function addBeforeWorktree(cwd: string, ports: Ports): Promise<BeforeWorktree> {
  const prefix = await projectPrefix(cwd, ports);
  const root = join(await realTmpdir(ports), `be-before-${randomUUID()}`);
  const path = prefix === '' ? root : join(root, prefix);
  const gitSha = await ports.git.headSha(cwd);
  const add = await ports.exec.run('git', ['worktree', 'add', '--detach', root, 'HEAD'], cwd);
  if (add.code !== 0) {
    return refuse(failure('git worktree add', add.code, `${add.stderr}${add.stdout}`));
  }
  const install = await frozenInstall(cwd, ports);
  const result = await ports.exec.run(install.command, install.args, path);
  if (result.code !== 0) {
    await removeWorktree(cwd, root, ports);
    return refuse(
      failure(
        `${install.command} ${install.args.join(' ')}`,
        result.code,
        `${result.stderr}${result.stdout}`,
      ),
    );
  }
  return { path, gitSha, root };
}

export async function removeWorktree(cwd: string, path: string, ports: Ports): Promise<void> {
  await attempt(async () => ports.exec.run('git', ['worktree', 'remove', '--force', path], cwd));
}
