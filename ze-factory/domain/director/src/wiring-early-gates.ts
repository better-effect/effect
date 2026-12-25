import { op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { DEFAULT_EARLY_GATES } from '@better-effect/zf-model';
import type { GateExecutorConfig } from '@better-effect/zf-model';
import { dropEarlyTree, earlyTreePathOf, makeEarlyTree } from '@better-effect/zf-worktrees';
import type { EarlyTreeDeps, EarlyTreePlace } from '@better-effect/zf-worktrees';
import { EARLY_OWNER } from './finish-early-gates.ts';
import type { EarlyTrees } from './finish-types.ts';
import type { WiringContext } from './loop-context.ts';
import { runFilesFor } from './wiring-deps.ts';
import { instanceOf } from './wiring-leftovers.ts';
import { tuningOf } from './wiring-tuning.ts';

export function ciOnlyGatesOf(config: GateExecutorConfig | undefined): readonly string[] {
  if (config?.kind === 'ci') return config.ciGates;
  return config?.kind === 'overflow' ? (config.alwaysCi ?? []) : [];
}

export function earlyTreesOf(c: WiringContext): EarlyTrees | undefined {
  const { config, mainClone } = c.plan;
  if (!(config.earlyGates ?? DEFAULT_EARLY_GATES).enabled) return undefined;
  const { worktreesFolder, nxCacheFolder } = config;
  const plain: EarlyTreeDeps = {
    git: c.git,
    lock: c.lock,
    files: runFilesFor(c),
    exec: c.deps.exec,
  };
  const placeOf = (slot: string): EarlyTreePlace => ({ mainClone, worktreesFolder, slot });
  return {
    skip: ciOnlyGatesOf(config.gateExecutor),
    make: ({ slot, issue, ...ask }) => {
      const owner = {
        kind: 'prepare' as const,
        slot: `${EARLY_OWNER}${slot}`,
        issue,
        cancelled: () => c.memory.signal.kind === 'now',
        beside: true,
      };
      return makeEarlyTree(
        { ...plain, exec: queuedExec(c.heavy, owner, c.deps.exec) },
        {
          ...ask,
          ...placeOf(slot),
          instance: instanceOf(c),
          nxCacheFolder,
          times: tuningOf(c).prepare,
        },
      );
    },
    drop: ({ slot, sha }) =>
      op('early-tree-drop')(async (ctx) => {
        const path = earlyTreePathOf(placeOf(slot), sha);
        const gone = await ctx.use(dropEarlyTree(plain, path));
        if (!gone) c.deps.log.event({ slot, event: 'early-tree-kept', detail: { path } });
      }),
  };
}
