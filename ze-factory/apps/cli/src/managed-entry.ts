import { resource } from '@better-effect/core';
import { asResult, causeOf, op, panic, scope, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listenSupervisorSignals } from '@better-effect/zf-host-node';
import type { SignalTarget, SupervisorSignals } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import { ContributeExit } from './exit-report.ts';
import { processManager } from './process-manager.ts';
import type { ManagerInput, ProcessManager, ProcessStartError } from './process-manager.ts';

export interface ManagedInput extends Omit<ManagerInput, 'personStopped'> {
  readonly target: SignalTarget;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly say: (line: string) => void;
}

function forwardTerm(
  input: ManagedInput,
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

function startError(input: ManagedInput, error: ProcessStartError): ContributeExit {
  const revision = input.revision?.()?.slice(0, 40) ?? 'unknown';
  const line =
    error.name === 'MissingTarget'
      ? `contribute: incompatible revision ${revision}: missing ${error.target} executable`
      : 'contribute: a managed process is already active';
  input.event('supervisor-end', { code: EXIT.fault, revision, reason: error.name });
  return new ContributeExit({ code: EXIT.fault, line });
}

export function managedEntry(
  input: ManagedInput,
  runPolicy: (signals: SupervisorSignals, manager: ProcessManager) => Op<number, ProcessStartError>,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('managed-entry')(async (ctx) => {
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
    const policy = runPolicy(signals, manager);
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
