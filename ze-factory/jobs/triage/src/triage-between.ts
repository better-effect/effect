import { op } from '@better-effect/kernel';
import type { BetweenPasses, UnheldPorts } from '@better-effect/zf-job-contract';
import { DEFAULT_UNBLOCK } from '@better-effect/zf-model';
import { classifyFrom } from '@better-effect/zf-process-rules';
import { logUnblock, unblockPass } from './unblock-pass.ts';

export const UNBLOCK_RETRY_MS = 300_000;

interface Due {
  readonly at: number;
  readonly perPass: number;
}

export function unblockBetween(): BetweenPasses {
  const memory: { doneAt?: number; saidAt?: number; retryAt: number } = { retryAt: 0 };
  const dueOf = ({ setup, signals, clock }: UnheldPorts): Due | undefined => {
    const { enabled, perPass } = setup.config.stall?.unblock ?? DEFAULT_UNBLOCK;
    const at = signals.stalledAt();
    if (!enabled || at === undefined || at === memory.doneAt) return undefined;
    return clock.now() < memory.retryAt ? undefined : { at, perPass };
  };
  return {
    unheld: (ports) => {
      const due = dueOf(ports);
      if (due === undefined || due.at === memory.saidAt) return;
      memory.saidAt = due.at;
      logUnblock(ports.log, { roots: 0, taken: 0, left: [], why: 'no-lease' });
    },
    next: (ports) => {
      const due = dueOf(ports);
      if (due === undefined) return undefined;
      const now = ports.clock.now();
      memory.retryAt = now + UNBLOCK_RETRY_MS;
      return () =>
        op('triage-unblock')(async (ctx) => {
          if (
            (await ctx.use(
              unblockPass(ports, {
                now,
                perPass: due.perPass,
                classifyFrom: classifyFrom(ports.setup.options),
              }),
            )) === 'unread'
          )
            return;
          memory.doneAt = due.at;
          memory.retryAt = now;
        });
    },
  };
}
