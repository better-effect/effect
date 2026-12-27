import { notImplemented, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { orderFileOf, recordOf } from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import { leaseSelfOf } from './job-lease.ts';
import { jobLine } from './job-order.ts';
import { failPass } from './job-pass.ts';

export function sendPass(
  ports: JobPorts,
  input: { readonly slot: string; readonly memory: JobMemory },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-send-pass')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    const self = record === undefined ? undefined : leaseSelfOf(record);
    const run = record?.run;
    if (self === undefined || run === null || run === undefined) return;
    const file = orderFileOf(run.runDir);
    const line = jobLine({
      job: self.job,
      agentId: self.agentId,
      model: self.model,
      runId: run.runId,
      orderFile: file,
    });
    if ('unsafe' in line) {
      await ctx.use(failPass(ports, { ...input, cause: 'unsafe-line' }));
      return;
    }
    const sent = await ctx.use(ports.send({ slot: input.slot, line, file }));
    if (sent.kind === 'failed') {
      await ctx.use(failPass(ports, { ...input, cause: sent.cause }));
    }
  });
}

export const runJob: (
  ports: JobPorts,
  input: { readonly slot: string; readonly memory: JobMemory },
) => Op<void, StateError> = notImplemented;
