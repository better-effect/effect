import { queuedExec } from '@better-effect/zf-heavy-queue';
import type { QueuedOwner } from '@better-effect/zf-heavy-queue';
import { runFilesOf } from '@better-effect/zf-state';
import { POOL_SLOT } from '@better-effect/zf-worktrees';
import type { TakeRoom } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { poolPass } from './pool-pass.ts';
import type { PoolPorts, PoolTakePorts } from './pool-pass.ts';
import { roomPoolOf } from './pool-plan.ts';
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
  const roomPool = roomPoolOf(c.plan);
  const { load, freeMemory } = c.deps.host;
  return {
    ...takePortsOf(c),
    ...backgroundPlaceOf(c),
    config: roomPool,
    ...(load === undefined ? {} : { load }),
    ...(freeMemory === undefined ? {} : { freeMemory }),
    spareLane: () => c.heavy.spare?.('prepare') !== false,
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

export interface RoomAsker {
  readonly slot: string;
  readonly issue: number;
  readonly follows: boolean;
  readonly noteWait?: NonNullable<QueuedOwner['noteWait']>;
}

function askPortsOf(c: WiringContext, asker: RoomAsker): PoolPorts {
  const { slot, issue, follows, noteWait } = asker;
  return {
    ...poolPortsOf(c),
    execFor: (entry) => {
      const queued = queuedExec(
        c.heavy,
        {
          kind: 'prepare',
          slot,
          issue,
          cancelled: () => entry.flag.aborted,
          beside: true,
          endsWithRunner: true,
          ...(noteWait === undefined ? {} : { noteWait }),
        },
        c.deps.exec,
      );
      return (input) => queued(follows ? { ...input, follows } : input);
    },
  };
}

export function takeRoomOf(c: WiringContext, asker?: RoomAsker): { readonly takeRoom?: TakeRoom } {
  const { size, cloneOnAsk } = roomPoolOf(c.plan);
  if (size <= 0) return {};
  const makes = cloneOnAsk === true && asker !== undefined ? askPortsOf(c, asker) : undefined;
  return { takeRoom: takeRoomFor(takePortsOf(c), c.memory.pool, makes) };
}
