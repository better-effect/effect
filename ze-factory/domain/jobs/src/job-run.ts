import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, JobName, SlotRecord } from '@better-effect/zf-model';
import { jobOf, vendorPairOf } from '@better-effect/zf-job-contract';
import { beatLease } from './job-beat.ts';
import { minutesOf, nextPickAfter, orderFileOf, passLimitMs, recordOf } from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import { LEASE_STEP, leaseSelfOf, slotOf } from './job-lease.ts';
import { NO_NOTE, jobLine, writeJobOrder } from './job-order.ts';
import { endPass, failPass } from './job-pass.ts';
import { freshTiming, isoOf, ownValue, runIDOf, tried } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';

function phraseOf(ports: JobPorts, job: JobName): string {
  return jobOf(ports.plugins, job)?.model?.phrase ?? '';
}

function taskFileOf(ports: JobPorts, job: JobName): string {
  return ownValue(ports.config.jobTasks, job) ?? '';
}

export function sendPass(
  ports: JobPorts,
  input: { readonly slot: string; readonly memory: JobMemory },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-send-pass')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    if (record === undefined) return;
    const { run } = record;
    if (run === null) return;
    const self = leaseSelfOf(record);
    if (self === undefined) return;
    const file = orderFileOf(run.runDir);
    const line = jobLine({
      phrase: phraseOf(ports, self.job),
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

function begin(
  ports: JobPorts,
  input: {
    readonly record: SlotRecord;
    readonly runId: string;
    readonly runDir: string;
    readonly job: JobName;
    readonly now: number;
  },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-begin-pass')(async (ctx) => {
    const { record, job } = input;
    await ctx.use(
      patchSlot(ports.state, record.slot, (held) => ({
        ...held,
        phase: 'ordered',
        nextPickAt: nextPickAfter(input.now, minutesOf(ports.intervals, job)),
        run:
          held.run === null
            ? null
            : {
                ...held.run,
                runId: input.runId,
                runDir: input.runDir,
                entry: taskFileOf(ports, job),
                promptAttempts: 0,
                nudges: 0,
                outcome: null,
                promptSentAt: null,
                timing: freshTiming(LEASE_STEP, isoOf(input.now)),
              },
      })),
    );
    ports.log.event({
      slot: record.slot,
      runId: input.runId,
      event: 'pass-started',
      detail: { job },
    });
  });
}

export function runJob(
  ports: JobPorts,
  input: { readonly slot: string; readonly memory: JobMemory },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-run')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    if (record === undefined) return;
    const self = leaseSelfOf(record, vendorPairOf(ports.plugins, record.role));
    if (self === undefined) return;
    const now = ports.clock.now();
    const runID = runIDOf(self.agentId, now);
    const held = await ctx.use(
      beatLease(ports, { self, memory: input.memory.lease, now, run: runID, force: true }),
    );
    if (held.kind !== 'held') return;
    const runDir = await ctx.use(ports.files.runs.make(runID));
    await ctx.use(begin(ports, { record, runId: runID, runDir, job: self.job, now }));
    const base = await ctx.use(settleBase(ports));
    if (!base) {
      await ctx.use(failPass(ports, { ...input, cause: 'stand-on-main' }));
      return;
    }
    const issue = slotOf(ports.state, input.slot)?.run?.issue ?? 0;
    const written = await ctx.use(
      writeJobOrder(ports, {
        job: self.job,
        agentId: self.agentId,
        model: self.model,
        runId: runID,
        runDir,
        mainClone: ports.config.mainClone,
        taskFile: taskFileOf(ports, self.job),
        passEndsAt: isoOf(now + passLimitMs(minutesOf(ports.intervals, self.job))),
        logIssue: issue,
      }),
    );
    if (written.idle) {
      await ctx.use(
        endPass(ports, {
          ...input,
          outcome: 'completed',
          cause: undefined,
          summary: `the runner took ${String(written.takenCount)} issues into plan; no model work`,
          note: NO_NOTE,
        }),
      );
      return;
    }
    await ctx.use(sendPass(ports, input));
  });
}

function settleBase(ports: JobPorts): Op<boolean> {
  return op('job-stand-on-base')(async (ctx) => {
    const done = await ctx.use(tried(ports.standOnBase()));
    if (!done.ok)
      ports.log.event({ event: 'stand-on-main-failed', detail: { why: done.error.message } });
    return done.ok;
  });
}
