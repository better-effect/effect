import { any } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { SupervisorSignals } from '@better-effect/zf-host-node';
import { BAD_COMMIT_VARIABLE, RESTART_VARIABLE, withoutDenied } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import type { ContributeExit } from './exit-report.ts';
import type { ProcessManager, ProcessStartError } from './process-manager.ts';
import { managedEntry } from './managed-entry.ts';
import type { ManagedInput } from './managed-entry.ts';
import { childArgs, supervise } from './supervisor.ts';
import type { SupervisorPlace, SupervisorPorts } from './supervisor.ts';

export interface SupervisorEntryInput
  extends
    Pick<SupervisorPorts, 'afterEnd' | 'beforeStart' | 'claimsLive' | 'from' | 'stableMs'>,
    ManagedInput {
  readonly renew?: (
    place: SupervisorPlace,
    stopped: () => boolean,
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
  const { renew, ...ports } = input;
  return {
    ...ports,
    ...(renew === undefined
      ? {}
      : { renew: (place: SupervisorPlace) => renew(place, signals.personStopped) }),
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

export function supervisorEntry(input: SupervisorEntryInput): Op<number, ContributeExit> {
  return managedEntry(input, (signals, manager) => supervise(portsOf(input, signals, manager)));
}
