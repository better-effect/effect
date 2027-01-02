import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import process, { argv, env } from 'node:process';
import { DEFAULT_CLOCK, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT, HANDOVER_VARIABLE, HOME_FILES, homeOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { ContributeExit } from './exit-report.ts';
import { launchText, readLaunch } from './handover.ts';
import type { Handover } from './handover.ts';
import type { MainRuntime } from './main-runtime.ts';
import { managedEntry } from './managed-entry.ts';
import type { ManagedInput } from './managed-entry.ts';
import type { ProcessStartError } from './process-manager.ts';
import { processTargets } from './process-targets.ts';
import { ownEnv } from './supervisor-renew.ts';

interface BootstrapInput extends ManagedInput {
  readonly read: () => Op<string | undefined, StateError>;
}

function nextHandover(
  input: BootstrapInput,
  attempt: string,
  from: Handover | undefined,
): Op<Handover | undefined> {
  return op('bootstrap-handover')(async (ctx) => {
    const read = await ctx.use(settle(input.read()));
    if (read.kind !== 'ok' || read.value === undefined) return undefined;
    const request = readLaunch(read.value);
    if (
      request?.attempt !== attempt ||
      !request.from ||
      request.from.restart <= (from?.restart ?? 0)
    )
      return undefined;
    return request.from;
  });
}

export function bootstrapEntry(input: BootstrapInput): Op<number, ContributeExit> {
  return managedEntry(input, (signals, manager) =>
    op<{ errors: ProcessStartError }>('bootstrap-loop')(async (ctx) => {
      let from: Handover | undefined;
      const base = ownEnv(input.env);
      while (!signals.personStopped()) {
        const attempt = randomUUID();
        const end = await ctx.use(
          manager.startSupervisor(input.args, {
            ...base,
            [HANDOVER_VARIABLE]: launchText(attempt, from),
          }),
        );
        if (end.signal !== null || end.code === null) {
          input.say('contribute: supervisor lost. Check for a running director before restarting.');
          return signals.personStopped() ? EXIT.interrupted : EXIT.fault;
        }
        if (end.code !== EXIT.renew) return end.code;
        if (signals.personStopped()) return EXIT.interrupted;
        const renewed = await ctx.use(nextHandover(input, attempt, from));
        if (signals.personStopped()) return EXIT.interrupted;
        if (!renewed) {
          input.say('contribute: invalid or stale supervisor handover. Restart pnpm contribute.');
          return EXIT.fault;
        }
        from = renewed;
      }
      return EXIT.interrupted;
    }),
  );
}

export function bootstrapOf(runtime: MainRuntime): Op<number, ContributeExit> {
  const home = homeOf(env, homedir());
  return bootstrapEntry({
    target: process,
    args: argv.slice(2),
    env,
    targets: processTargets(),
    clock: DEFAULT_CLOCK,
    event: runtime.noteEvent,
    say: runtime.reportLog.warn,
    read: () => runtime.ownFiles.runs.read(home, HOME_FILES.handover),
  });
}
