import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec, GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { prepareEnv, prepareWorktree } from './prepare.ts';
import type { PrepareTimes } from './prepare.ts';
import { passedRan } from './prepare-ran.ts';
import { CLONE_MS, CLONE_SCRIPT, CLONE_SHELL } from './room-clone.ts';
import { modulesHashOf } from './room-reuse.ts';
import { scratchRootOf } from './worktree-plan.ts';

export const EARLY_PREFIX = 'early-';
const MODULES_FOLDER = 'node_modules';
const EARLY_STEPS: readonly string[] = Object.freeze(['build-lint']);
const NAME_LENGTH = 12;
const REMOVE_PROGRAM = '/bin/rm';

export interface EarlyTreeDeps {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly files: RunFiles;
  readonly exec: Exec;
}
export interface EarlyTreePlace {
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly slot: string;
}
export interface EarlyTreeInput extends EarlyTreePlace {
  readonly sha: string;
  readonly from: string;
  readonly runId: string;
  readonly instance: string;
  readonly nxCacheFolder: string;
  readonly runDir: string;
  readonly times?: PrepareTimes | undefined;
}

export function earlyRootOf(place: EarlyTreePlace): string {
  return scratchRootOf(
    place.mainClone,
    place.worktreesFolder,
    `${EARLY_PREFIX}${place.slot.replaceAll('/', '-')}`,
  );
}

export function earlyTreePathOf(place: EarlyTreePlace, sha: string): string {
  return `${earlyRootOf(place)}/${sha.slice(0, NAME_LENGTH)}`;
}

export function dropEarlyTree(deps: EarlyTreeDeps, path: string): Op<boolean> {
  return op('drop-early-tree')(async (ctx) => {
    const { git, lock, exec } = deps;
    await ctx.use(
      ranOf(
        exec({
          command: REMOVE_PROGRAM,
          args: ['-rf', `${path}/${MODULES_FOLDER}`, `${path}.clone`],
          timeout: CLONE_MS,
        }),
      ),
    );
    return (await ctx.use(attemptGit(lock.run(git.removeWorktree(path, true))))).ok;
  });
}

function leftDropped(deps: EarlyTreeDeps, input: EarlyTreeInput): Op<boolean> {
  return op('drop-left-early-trees')(async (ctx) => {
    const root = `${earlyRootOf(input)}/`;
    const trees = await ctx.use(attemptGit(deps.git.worktrees()));
    if (!trees.ok) return false;
    for (const { path } of trees.value.filter((tree) => tree.path.startsWith(root))) {
      const owner = await ctx.use(attemptGit(deps.git.readWorktreeInstance(path)));
      const own = owner.ok && (owner.value ?? input.instance) === input.instance;
      if (!own || !(await ctx.use(dropEarlyTree(deps, path)))) return false;
    }
    return true;
  });
}

function modulesCloned(deps: EarlyTreeDeps, input: EarlyTreeInput, path: string): Op<boolean> {
  return op('early-tree-modules')(async (ctx) => {
    const ignored = await ctx.use(attemptGit(deps.git.ignored(input.from)));
    if (!ignored.ok) return false;
    const folders = ignored.value
      .map((each) => each.replace(/\/$/u, ''))
      .filter((each) => each === MODULES_FOLDER || each.endsWith(`/${MODULES_FOLDER}`));
    if (!folders.includes(MODULES_FOLDER)) return false;
    const ran = await ctx.use(
      ranOf(
        deps.exec({
          command: CLONE_SHELL,
          args: [CLONE_SCRIPT, input.from, path, ...folders],
          cwd: path,
          env: prepareEnv(input.mainClone, input.nxCacheFolder),
          timeout: CLONE_MS,
          heavy: true,
        }),
      ),
    );
    if (!passedRan(ran)) return false;
    const own = await ctx.use(modulesHashOf(deps.files, path));
    return own !== undefined && own === (await ctx.use(modulesHashOf(deps.files, input.from)));
  });
}

function placed(deps: EarlyTreeDeps, input: EarlyTreeInput, path: string): Op<boolean> {
  return op('early-tree-placed')(async (ctx) => {
    const { git, lock } = deps;
    const added = await ctx.use(
      attemptGit(lock.run(git.addWorktree({ kind: 'detached', path, commitish: input.sha }))),
    );
    if (!added.ok) return false;
    const marked = await ctx.use(attemptGit(git.markWorktree(path, input.runId, input.instance)));
    return marked.ok;
  });
}

export function makeEarlyTree(deps: EarlyTreeDeps, input: EarlyTreeInput): Op<string | undefined> {
  return op('make-early-tree')(async (ctx) => {
    if (!(await ctx.use(leftDropped(deps, input)))) return undefined;
    const path = earlyTreePathOf(input, input.sha);
    if (!(await ctx.use(placed(deps, input, path)))) return undefined;
    if (!(await ctx.use(modulesCloned(deps, input, path)))) return undefined;
    const prepared = await ctx.use(
      prepareWorktree(deps.exec, deps.files, {
        worktree: path,
        mainClone: input.mainClone,
        nxCacheFolder: input.nxCacheFolder,
        runDir: input.runDir,
        signal: ctx.signal,
        git: deps.git,
        times: input.times,
        steps: EARLY_STEPS,
      }),
    );
    return prepared.kind === 'ready' ? path : undefined;
  });
}
