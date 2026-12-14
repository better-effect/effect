import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { join } from 'node:path';
import type { DependencyPlan } from './deps-types.ts';
import type { Ports } from './ports.ts';
import type { ProjectInfo, ToolingChange } from './types.ts';

export type Manager = 'pnpm' | 'yarn' | 'npm' | 'bun';

const LOCKFILES: Readonly<Record<string, Manager>> = Object.freeze({
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'package-lock.json': 'npm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
});

export async function packageManager(
  project: ProjectInfo,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Promise<Manager> {
  for (const [lockfile, manager] of Object.entries(LOCKFILES)) {
    if (await ports.fs.exists(join(project.cwd, lockfile))) return manager;
  }
  const declared = manifest['packageManager'];
  const name = typeof declared === 'string' ? declared.split('@')[0] : undefined;
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm';
}

export const cleanTsconfigs: (
  project: ProjectInfo,
  removedTooling: readonly string[],
  ports: Ports,
) => Op<readonly ToolingChange[]> = notImplemented;

export const writeManifest: (
  path: string,
  text: string,
  parsed: Readonly<Record<string, unknown>>,
  plan: DependencyPlan,
  ports: Ports,
) => Op<void> = notImplemented;
