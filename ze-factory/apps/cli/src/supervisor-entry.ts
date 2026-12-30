import { any, resource } from '@better-effect/core';
import { asResult, causeOf, op, panic, scope, settle } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { listenSupervisorSignals } from '@better-effect/zf-host-node';
import type { ChildEnd, SignalTarget, SupervisorSignals } from '@better-effect/zf-host-node';
import {
  BAD_COMMIT_VARIABLE,
  EXIT,
  RESTART_VARIABLE,
  withoutDenied,
} from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import { ContributeExit } from './exit-report.ts';
import { processManager } from './process-manager.ts';
import type { ManagerInput, ProcessManager, ProcessStartError } from './process-manager.ts';
import { childArgs, supervise } from './supervisor.ts';
import type { SupervisorPlace, SupervisorPorts } from './supervisor.ts';

export interface NextSupervisor {
  readonly start: (env: Readonly<Record<string, string>>) => Op<ChildEnd, ProcessStartError>;
  readonly personStopped: () => boolean;
}

export interface SupervisorEntryInput
  extends
    Pick<SupervisorPorts, 'afterEnd' | 'beforeStart' | 'claimsLive' | 'from' | 'stableMs'>,
    Pick<ManagerInput, 'targets' | 'revision' | 'spawn'> {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly target: SignalTarget;
  readonly clock: Clock;
  readonly event: (name: string, detail: Readonly<Record<string, JSONValue>>) => void;
  readonly say: (line: string) => void;
  readonly renew?: (
    place: SupervisorPlace,
    next: NextSupervisor,
  ) => Op<number | undefined, ProcessStartError>;
  readonly badCommit?: () => string | undefined;
}

export function childEnvOf(
  env: Readonly<Record<string, string | undefined>>,
  restart: number,
  badCommit?: string,
): Readonly<Record<string, string>> {
  const kept = Object.entries(withoutDenied(env)).filter(
    (pair): pair is [string, string] => typeof pair[1] === 'string',
  );
  return {
    ...Object.fromEntries(kept),
    [RESTART_VARIABLE]: String(restart),
    ...(badCommit === undefined ? {} : { [BAD_COMMIT_VARIABLE]: badCommit }),
  };
}

function nap(clock: Clock, ms: number, arrival: SupervisorSignals['arrival']): Op<void> {
  return any([
    op('supervisor-timer')(async (ctx) => clock.sleep(ms, { signal: ctx.signal })),
    op('supervisor-arrival')(async (ctx) => arrival(ctx.signal)),
  ]);
}

function forwardTerm(
  input: SupervisorEntryInput,
  signals: SupervisorSignals,
  manager: ProcessManager,
): Op<void> {
  return op('forward-term')(async (ctx) => {
    await signals.termination(ctx.signal);
    if (ctx.signal.aborted) return;
    const sent = await ctx.use(settle(manager.terminateCurrent()));
    if (sent.kind === 'failure') {
      const { target, attempt } = sent.error;
      input.event('process-control-failed', { target, attempt });
    } else if (sent.kind === 'defect') panic(sent.defect);
  });
}

function restartLine(detail: Readonly<Record<string, JSONValue>>): string {
  const code = typeof detail['code'] === 'number' ? String(detail['code']) : 'none';
  const signal = typeof detail['signal'] === 'string' ? detail['signal'] : 'none';
  const seconds = typeof detail['waitMs'] === 'number' ? Math.round(detail['waitMs'] / 1000) : 0;
  return `contribute: the runner ended (code ${code}, signal ${signal}); it starts again in ${String(seconds)} s`;
}

function portsOf(
  input: SupervisorEntryInput,
  signals: SupervisorSignals,
  manager: ProcessManager,
): SupervisorPorts {
  const next: NextSupervisor = {
    start: (env) => manager.startSupervisor(input.args, env),
    personStopped: signals.personStopped,
  };
  const { renew, ...ports } = input;
  return {
    ...ports,
    ...(renew === undefined ? {} : { renew: (place: SupervisorPlace) => renew(place, next) }),
    start: (restart) =>
      manager.startDirector(
        childArgs(input.args, restart),
        childEnvOf(input.env, restart, input.badCommit?.()),
      ),
    sleep: (ms) => nap(input.clock, ms, signals.arrival),
    personStopped: signals.personStopped,
    event: (name, detail) => {
      input.event(name, detail);
      if (name === 'supervisor-restart') input.say(restartLine(detail));
    },
  };
}

function startError(input: SupervisorEntryInput, error: ProcessStartError): ContributeExit {
  const revision = input.revision?.()?.slice(0, 40) ?? 'unknown';
  const line =
    error.name === 'MissingTarget'
      ? `contribute: incompatible revision ${revision}: missing ${error.target} executable`
      : 'contribute: a managed process is already active';
  input.event('supervisor-end', { code: EXIT.fault, revision, reason: error.name });
  return new ContributeExit({ code: EXIT.fault, line });
}

export function supervisorEntry(input: SupervisorEntryInput): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('supervisor-entry')(async (ctx) => {
    const acquire = op('supervisor-signals')(async () =>
      Promise.resolve(listenSupervisorSignals(input.target)),
    );
    await using listener = await ctx.use(
      resource(acquire, (signals) => {
        signals.close();
      }),
    );
    const signals = listener.value;
    const manager = processManager({ ...input, personStopped: signals.personStopped });
    const policy = supervise(portsOf(input, signals, manager));
    const result = await ctx.use(
      scope(async (group) => {
        group.spawn(forwardTerm(input, signals, manager));
        const observed = await group.spawn(asResult(policy)).done;
        if (observed.kind !== 'ok') return panic(causeOf(observed));
        return observed.value;
      }),
    );
    if (result.kind === 'failure') return ctx.fail(startError(input, result.error));
    if (result.kind !== 'ok') return panic(causeOf(result));
    const code = result.value;
    return code === 0 ? 0 : ctx.fail(new ContributeExit({ code, line: '' }));
  });
}
