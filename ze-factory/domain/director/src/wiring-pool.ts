import { queuedExec } from '@better-effect/zf-heavy-queue';
import { DEFAULT_ROOM_POOL } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { POOL_SLOT } from '@better-effect/zf-worktrees';
import type { TakeRoom } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { poolPass } from './pool-pass.ts';
import type { PoolPorts, PoolTakePorts } from './pool-pass.ts';
import { takeRoomFor } from './pool-take.ts';
import type { Steps } from './steps.ts';
import { instanceOf } from './wiring-leftovers.ts';
import { backgroundPlaceOf } from './wiring-background.ts';

const NO_ISSUE = 0;

function takePortsOf(c: WiringContext): PoolTakePorts {
  return {
    git: c.git,
    lock: c.lock,
    files: runFilesOf(c.deps.files.runs),
    instance: instanceOf(c),
    built: c.plan.config.builtFiles,
    log: c.deps.log,
    now: () => c.deps.clock.now(),
  };
}

export function poolPortsOf(c: WiringContext): PoolPorts {
  const { config } = c.plan;
  const roomPool = config.roomPool ?? DEFAULT_ROOM_POOL;
  const { load, freeMemory } = c.deps.host;
  return {
    ...takePortsOf(c),
    ...backgroundPlaceOf(c),
    config: roomPool,
    ...(load === undefined ? {} : { load }),
    ...(freeMemory === undefined ? {} : { freeMemory }),
    execFor: (entry) =>
      queuedExec(
        c.heavy,
        {
          kind: 'prepare',
          slot: POOL_SLOT,
          issue: NO_ISSUE,
          cancelled: () => entry.flag.aborted,
          background: () => true,
          beside: (roomPool.parallel ?? 1) > 1,
        },
        c.deps.exec,
      ),
  };
}

export function roomPoolStepOf(c: WiringContext): Pick<Steps, 'roomPool'> {
  const ports = poolPortsOf(c);
  return { roomPool: (input) => poolPass(ports, c.memory.pool, input.now) };
}

export function takeRoomOf(c: WiringContext): { readonly takeRoom?: TakeRoom } {
  const { roomPool } = c.plan.config;
  if (roomPool === undefined || roomPool.size <= 0) return {};
  return { takeRoom: takeRoomFor(takePortsOf(c), c.memory.pool) };
}
