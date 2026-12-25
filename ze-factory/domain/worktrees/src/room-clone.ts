import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec, GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { isClonedOutput } from './ignored.ts';
import { prepareEnv } from './prepare.ts';
import type { StopSignal } from './prepare.ts';
import { passedRan } from './prepare-ran.ts';
import type { PoolNote } from './room-pool-text.ts';
import { modulesHashOf } from './room-reuse.ts';

export const CLONE_SHELL = '/bin/sh';
export const CLONE_SCRIPT = `${import.meta.dirname}/room-clone.sh`;
export const CLONE_MS = 600_000;
const ROOT_MODULES = 'node_modules';

export interface PoolSeed {
  readonly path: string;
  readonly note: PoolNote;
}
export interface CloneDeps {
  readonly git: GitPort;
  readonly files: RunFiles;
  readonly exec: Exec;
}
export interface CloneInput {
  readonly path: string;
  readonly mainClone: string;
  readonly nxCacheFolder: string;
  readonly signal: StopSignal;
}

export function entryAt(git: GitPort, at: string): Op<WorktreeEntry | undefined> {
  return op('pool-entry-at')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    return trees.ok ? trees.value.find((tree) => tree.path === at) : undefined;
  });
}

function seedStands(deps: CloneDeps, seed: PoolSeed): Op<boolean> {
  return op('pool-seed-stands')(async (ctx) => {
    const entry = await ctx.use(entryAt(deps.git, seed.path));
    if (entry?.head !== seed.note.sha || entry.branch !== undefined) return false;
    return (await ctx.use(modulesHashOf(deps.files, seed.path))) === seed.note.modules;
  });
}

function outputsOf(git: GitPort, at: string): Op<readonly string[]> {
  return op('pool-seed-outputs')(async (ctx) => {
    const ignored = await ctx.use(attemptGit(git.ignored(at)));
    if (!ignored.ok) return [];
    const outputs = ignored.value.map((each) => each.replace(/\/$/u, '')).filter(isClonedOutput);
    return outputs.includes(ROOT_MODULES) ? outputs : [];
  });
}

export function cloneRoom(deps: CloneDeps, seed: PoolSeed, input: CloneInput): Op<boolean> {
  return op('clone-room')(async (ctx) => {
    if (!(await ctx.use(seedStands(deps, seed)))) return false;
    const outputs = await ctx.use(outputsOf(deps.git, seed.path));
    if (outputs.length === 0 || input.signal.aborted) return false;
    const ran = await ctx.use(
      ranOf(
        deps.exec({
          command: CLONE_SHELL,
          args: [CLONE_SCRIPT, seed.path, input.path, ...outputs],
          cwd: input.path,
          env: prepareEnv(input.mainClone, input.nxCacheFolder),
          timeout: CLONE_MS,
          abort: input.signal,
          heavy: true,
        }),
      ),
    );
    if (!passedRan(ran) || !(await ctx.use(seedStands(deps, seed)))) return false;
    return (await ctx.use(modulesHashOf(deps.files, input.path))) === seed.note.modules;
  });
}
