import path from 'node:path';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { DEFAULT_PREPARE_AHEAD, runFolderOf } from '@better-effect/zf-model';
import type { CandidatePorts } from '@better-effect/zf-claims';
import { runFilesOf } from '@better-effect/zf-state';
import { AHEAD_SLOT } from '@better-effect/zf-worktrees';
import { aheadPass } from './ahead-pass.ts';
import type { AdoptPorts, AheadPorts } from './ahead-pass.ts';
import { adoptFor } from './ahead-adopt.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { instanceOf } from './wiring-leftovers.ts';
import { tuningOf } from './wiring-tuning.ts';

function adoptPortsOf(c: WiringContext): AdoptPorts {
  return {
    git: c.git,
    lock: c.lock,
    instance: instanceOf(c),
    log: c.deps.log,
    now: () => c.deps.clock.now(),
    sleep: async (ms) => c.deps.clock.sleep(ms),
  };
}

export function aheadPortsOf(c: WiringContext, candidates: CandidatePorts): AheadPorts {
  const { mainClone, config } = c.plan;
  return {
    ...adoptPortsOf(c),
    config: config.prepareAhead ?? DEFAULT_PREPARE_AHEAD,
    files: runFilesOf(c.deps.files.runs),
    execFor: (entry) =>
      queuedExec(
        c.heavy,
        {
          kind: 'prepare',
          slot: AHEAD_SLOT,
          issue: entry.issue,
          cancelled: () => entry.flag.aborted,
          background: () => !entry.urgent,
        },
        c.deps.exec,
      ),
    heavy: c.heavy,
    candidates,
    login: () => c.cell.get().login,
    machine: () => c.cell.get().machine,
    root: path.join(mainClone, config.worktreesFolder),
    mainClone,
    nxCacheFolder: config.nxCacheFolder,
    times: tuningOf(c).prepare,
    freeBytes: () => c.deps.files.freeBytes(mainClone),
    runDirOf: (mark) => runFolderOf(c.commonDir, config.scratchFolder, mark),
    breakerMs: c.knowledge.limits.breaker,
  };
}

function enabled(c: WiringContext): boolean {
  return (c.plan.config.prepareAhead ?? DEFAULT_PREPARE_AHEAD).count > 0;
}

export function prepareAheadStepOf(
  c: WiringContext,
  candidates: CandidatePorts,
): Steps['prepareAhead'] {
  if (!enabled(c)) return undefined;
  const ports = aheadPortsOf(c, candidates);
  return (input) => aheadPass(ports, c.memory.ahead, input.now);
}

export function adoptOf(c: WiringContext): ReturnType<typeof adoptFor> | undefined {
  return enabled(c) ? adoptFor(adoptPortsOf(c), c.memory.ahead) : undefined;
}
