import { DEFAULT_RELEASE_DEADLINE_MS } from '@better-effect/core';
import { NamedError, op, panic, run } from '@better-effect/kernel';
import { cancellation, isAborted, onAborted } from '@better-effect/kernel/internal';
import type { Cancellation } from '@better-effect/kernel/internal';
import type { Clock, Op } from '@better-effect/kernel';
import { SPAWN_FAILED, spawnProcess } from '@better-effect/zf-host-node';
import type { ChildEnd, SpawnedProcess, SpawnProcessInput } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import { missingTarget } from './process-targets.ts';
import type { MissingTarget, ProcessTargets } from './process-targets.ts';
import type { FailureEvent } from './start-failure.ts';

export class ProcessBusy extends NamedError('ProcessBusy') {}
export class SignalDeliveryFailed extends NamedError('SignalDeliveryFailed')<{
  readonly target: keyof ProcessTargets;
  readonly attempt: number;
}> {}

export type ProcessStartError = ProcessBusy | MissingTarget;
type LaunchEnv = Readonly<Record<string, string>>;
type Start = (args: readonly string[], env: LaunchEnv) => Op<ChildEnd, ProcessStartError>;

export interface ProcessManager {
  readonly startDirector: Start;
  readonly startSupervisor: Start;
  readonly terminateCurrent: () => Op<void, SignalDeliveryFailed>;
}

export interface ManagerInput {
  readonly targets: ProcessTargets;
  readonly clock: Clock;
  readonly event: FailureEvent;
  readonly personStopped: () => boolean;
  readonly revision?: () => string | undefined;
  readonly spawn?: (input: SpawnProcessInput) => ReturnType<typeof spawnProcess>;
}

interface Reservation {
  readonly target: keyof ProcessTargets;
  readonly attempt: number;
  readonly revision: string | null;
  readonly closed: Cancellation;
  child?: SpawnedProcess;
  release?: Promise<void>;
}

function detailOf({ target, attempt, revision }: Reservation) {
  return { target, attempt, revision };
}

async function release(input: ManagerInput, slot: Reservation): Promise<void> {
  const wait = op('process-stop-deadline')(async (ctx) => ctx.sleep(DEFAULT_RELEASE_DEADLINE_MS));
  const result = await run(wait, {}, { clock: input.clock, signal: slot.closed.signal });
  if (result.kind === 'ok' && !slot.closed.signal.aborted)
    input.event('process-stop-overdue', detailOf(slot));
  if (result.kind === 'defect') input.event('process-stop-timer-failed', detailOf(slot));
}

function requestTerm(input: ManagerInput, slot: Reservation): SignalDeliveryFailed | undefined {
  if (!slot.child || slot.release || slot.closed.signal.aborted) return undefined;
  slot.release = release(input, slot);
  return slot.child.term() ? undefined : new SignalDeliveryFailed(detailOf(slot));
}

const INTERRUPTED: ChildEnd = Object.freeze({ code: EXIT.interrupted, signal: null, livedMs: 0 });
const FAILED: ChildEnd = Object.freeze({ code: null, signal: SPAWN_FAILED, livedMs: 0 });

function afterFailure(end: ChildEnd, targets: ProcessTargets): MissingTarget | undefined {
  return end.code === EXIT.check || end.signal === SPAWN_FAILED
    ? missingTarget(targets)
    : undefined;
}

export function processManager(input: ManagerInput): ProcessManager {
  const spawn = input.spawn ?? spawnProcess;
  let active: Reservation | undefined;
  let stopped = false;
  let attempt = 0;
  const stopping = (): boolean => stopped || input.personStopped();
  const terminate = (slot: Reservation): void => {
    if (requestTerm(input, slot)) input.event('process-control-failed', detailOf(slot));
  };

  const complete = (slot: Reservation, end: ChildEnd): void => {
    if (active !== slot) return;
    active = undefined;
    slot.closed.abort();
    input.event('process-end', { ...detailOf(slot), ...end });
  };

  const observe = async (
    slot: Reservation,
    child: SpawnedProcess,
    resolve: (end: ChildEnd) => void,
  ): Promise<void> => {
    const end = await child.done;
    resolve(end);
    complete(slot, end);
  };

  const published = async (
    slot: Reservation,
    child: SpawnedProcess,
    signal: AbortSignal,
  ): Promise<ChildEnd> => {
    slot.child = child;
    const wait = Promise.withResolvers<ChildEnd>();
    const observed = observe(slot, child, wait.resolve);
    const detach = onAborted(signal, () => {
      wait.resolve(INTERRUPTED);
    });
    if (stopped) terminate(slot);
    try {
      const end = await wait.promise;
      if (signal.aborted) {
        stopped = true;
        terminate(slot);
        await slot.release;
        signal.throwIfAborted();
      }
      await observed;
      return end;
    } finally {
      detach();
    }
  };

  const reserve = (target: keyof ProcessTargets): Reservation => {
    const slot: Reservation = {
      target,
      attempt: ++attempt,
      revision: input.revision?.()?.slice(0, 40) ?? null,
      closed: cancellation(),
    };
    active = slot;
    input.event('process-launch', detailOf(slot));
    return slot;
  };

  const start =
    (target: keyof ProcessTargets): Start =>
    (args, env) =>
      op<{ errors: ProcessStartError }>('process-start')(async (ctx) => {
        if (active !== undefined) return ctx.fail(new ProcessBusy());
        if (stopping()) return INTERRUPTED;
        const slot = reserve(target);
        const missing = missingTarget(input.targets);
        if (missing !== undefined || stopping() || isAborted(ctx.signal)) {
          active = undefined;
          ctx.signal.throwIfAborted();
          if (missing !== undefined) return ctx.fail(missing);
          return INTERRUPTED;
        }
        const onControlError = (): void => {
          input.event('process-control-failed', detailOf(slot));
        };
        const launched = spawn({
          entry: input.targets[target],
          args,
          env,
          clock: input.clock,
          onSpawn: () => {
            input.event('process-spawned', detailOf(slot));
          },
          onControlError,
        });
        if (launched.kind !== 'ok') {
          complete(slot, FAILED);
          return launched.kind === 'defect' ? panic(launched.defect) : FAILED;
        }
        const end = await published(slot, launched.value, ctx.signal);
        const gone = afterFailure(end, input.targets);
        return gone === undefined ? end : ctx.fail(gone);
      });

  return {
    startDirector: start('director'),
    startSupervisor: start('supervisor'),
    terminateCurrent: () => {
      const slot = active;
      return op<{ errors: SignalDeliveryFailed }>('process-terminate')(async (ctx) => {
        stopped = true;
        const failed = slot !== undefined && slot === active ? requestTerm(input, slot) : undefined;
        return Promise.resolve(failed === undefined ? undefined : ctx.fail(failed));
      });
    },
  };
}
