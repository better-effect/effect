import { queuedExec } from '@better-effect/zf-heavy-queue';
import { valueOp } from '@better-effect/zf-model';
import type { CandidatePorts } from '@better-effect/zf-claims';
import { runFilesOf } from '@better-effect/zf-state';
import { AHEAD_SLOT } from '@better-effect/zf-worktrees';
import type { TakeRoom } from '@better-effect/zf-worktrees';
import { aheadPass } from './ahead-pass.ts';
import type { AdoptPorts, AheadPorts } from './ahead-pass.ts';
import { adoptFor } from './ahead-adopt.ts';
import { aheadPlanOf } from './ahead-state.ts';
import { spareRooms } from './pool-state.ts';
import type { WiringContext } from './loop-context.ts';
import type { Steps } from './steps.ts';
import { instanceOf } from './wiring-leftovers.ts';
import { backgroundPlaceOf } from './wiring-background.ts';
import { takeRoomOf } from './wiring-pool.ts';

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

function spareRoomOf(c: WiringContext, parallel: number): TakeRoom | undefined {
  const { takeRoom } = takeRoomOf(c);
  if (takeRoom === undefined) return undefined;
  return (ask) => (spareRooms(c.memory.pool) > parallel ? takeRoom(ask) : valueOp(undefined));
}

export function aheadPortsOf(c: WiringContext, candidates: CandidatePorts): AheadPorts {
  const { config, parallel, fromPool } = aheadPlanOf(c.plan.config);
  return {
    ...adoptPortsOf(c),
    ...backgroundPlaceOf(c),
    config,
    parallel,
    takeRoom: fromPool ? spareRoomOf(c, parallel) : undefined,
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
    breakerMs: c.knowledge.limits.breaker,
  };
}

function enabled(c: WiringContext): boolean {
  return aheadPlanOf(c.plan.config).config.count > 0;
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
