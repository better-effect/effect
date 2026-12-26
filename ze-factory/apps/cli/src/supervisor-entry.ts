import { any } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { listenSupervisorSignals, SPAWN_FAILED, spawnSelf } from '@better-effect/zf-host-node';
import type {
  ChildEnd,
  SignalTarget,
  SpawnedSelf,
  SpawnSelfInput,
} from '@better-effect/zf-host-node';
import {
  BAD_COMMIT_VARIABLE,
  CHILD_VARIABLE,
  RESTART_VARIABLE,
  withoutDenied,
} from '@better-effect/zf-model';
import type { EventName, JSONValue } from '@better-effect/zf-model';
import { ContributeExit } from './main-wiring.ts';
import { childArgs, supervise } from './supervisor.ts';
import type { SupervisorPlace, SupervisorPorts } from './supervisor.ts';

export interface NextSupervisor {
  readonly start: (env: Readonly<Record<string, string>>) => Op<ChildEnd>;
  readonly personStopped: () => boolean;
}

export interface SupervisorEntryInput extends Pick<
  SupervisorPorts,
  'afterEnd' | 'beforeStart' | 'claimsLive' | 'from' | 'stableMs'
> {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly target: SignalTarget;
  readonly clock: Clock;
  readonly event: (name: EventName, detail: Readonly<Record<string, JSONValue>>) => void;
  readonly say: (line: string) => void;
  readonly renew?: (place: SupervisorPlace, next: NextSupervisor) => Op<number | undefined>;
  readonly badCommit?: () => string | undefined;
  readonly spawn?: (input: SpawnSelfInput) => SpawnedSelf;
  readonly entry?: readonly string[];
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
    [CHILD_VARIABLE]: '1',
    [RESTART_VARIABLE]: String(restart),
    ...(badCommit === undefined ? {} : { [BAD_COMMIT_VARIABLE]: badCommit }),
  };
}

function spawned(input: SpawnSelfInput): SpawnedSelf {
  const made = spawnSelf(input);
  if (made.kind === 'ok') return made.value;
  return {
    done: Promise.resolve({ code: null, signal: SPAWN_FAILED, livedMs: 0 }),
    term: () => undefined,
  };
}

function nap(clock: Clock, ms: number, arrival: () => Promise<void>): Op<void> {
  return any([
    op('supervisor-timer')(async (ctx) => clock.sleep(ms, { signal: ctx.signal })),
    op('supervisor-arrival')(async (ctx) => {
      await Promise.race([
        arrival(),
        new Promise<void>((resolve) => {
          if (ctx.signal.aborted) resolve();
          ctx.signal.addEventListener(
            'abort',
            () => {
              resolve();
            },
            { once: true },
          );
        }),
      ]);
    }),
  ]);
}

function restartLine(detail: Readonly<Record<string, JSONValue>>): string {
  const code = typeof detail['code'] === 'number' ? String(detail['code']) : 'none';
  const signal = typeof detail['signal'] === 'string' ? detail['signal'] : 'none';
  const seconds = typeof detail['waitMs'] === 'number' ? Math.round(detail['waitMs'] / 1000) : 0;
  return `contribute: the runner ended (code ${code}, signal ${signal}); it starts again in ${String(seconds)} s`;
}

export function supervisorEntry(input: SupervisorEntryInput): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('supervisor-entry')(async (ctx) => {
    const spawn = input.spawn ?? spawned;
    const current: { child: SpawnedSelf | undefined } = { child: undefined };
    const signals = listenSupervisorSignals(input.target, () => {
      current.child?.term();
    });
    const run = (args: readonly string[], env: Readonly<Record<string, string>>): Op<ChildEnd> =>
      op('supervisor-child')(async (): Promise<ChildEnd> => {
        const child = spawn({
          args,
          env,
          ...(input.entry === undefined ? {} : { entry: input.entry }),
        });
        current.child = child;
        try {
          return await child.done;
        } finally {
          current.child = undefined;
        }
      });
    const next: NextSupervisor = {
      start: (env) => run(input.args, env),
      personStopped: signals.personStopped,
    };
    const { renew } = input;
    try {
      const code = await ctx.use(
        supervise({
          ...(input.beforeStart === undefined ? {} : { beforeStart: input.beforeStart }),
          ...(input.afterEnd === undefined ? {} : { afterEnd: input.afterEnd }),
          ...(input.claimsLive === undefined ? {} : { claimsLive: input.claimsLive }),
          ...(input.from === undefined ? {} : { from: input.from }),
          ...(renew === undefined ? {} : { renew: (place) => renew(place, next) }),
          ...(input.stableMs === undefined ? {} : { stableMs: input.stableMs }),
          start: (restart) =>
            run(
              childArgs(input.args, restart),
              childEnvOf(input.env, restart, input.badCommit?.()),
            ),
          sleep: (ms) => nap(input.clock, ms, signals.arrival),
          personStopped: signals.personStopped,
          event: (name, detail) => {
            input.event(name, detail);
            if (name === 'supervisor-restart') input.say(restartLine(detail));
          },
        }),
      );
      return code === 0 ? 0 : ctx.fail(new ContributeExit({ code, line: '' }));
    } finally {
      signals.close();
    }
  });
}
