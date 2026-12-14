import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

import { join } from 'node:path';
import { NamedError } from '@better-effect/core';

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

export class WorktreeError extends NamedError('WorktreeError')<{
  readonly message: string;
  readonly step: string;
  readonly code: number;
}> {}

export interface BeforeWorktree extends Worktree {
  readonly root: string;
}

export const addBeforeWorktree: (cwd: string, ports: Ports) => Op<BeforeWorktree> = notImplemented;

export const removeWorktree: (cwd: string, path: string, ports: Ports) => Op<void> = notImplemented;
