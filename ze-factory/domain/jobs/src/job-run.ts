import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, JobName, SlotRecord } from '@better-effect/zf-model';
import { jobOf, oneLineOf, vendorPairOf } from '@better-effect/zf-job-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import { beatLease } from './job-beat.ts';
import { minutesOf, nextPickAfter, orderFileOf, passLimitMs } from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import { LEASE_STEP, leaseSelfOf } from './job-lease.ts';
import type { LeaseSelf } from './job-lease.ts';
import { NO_NOTE, SUMMARY_MAX, jobLine, writeJobOrder } from './job-order.ts';
import { preparePass } from './job-prepare.ts';
import { endPass, failPass } from './job-pass.ts';
import { RUN_FILES, freshTiming, isoOf, ownValue, runIDOf, tried } from '@better-effect/zf-model';
import { patchSlot, slotOf } from '@better-effect/zf-state';

interface PassInput {
  readonly slot: string;
  readonly memory: JobMemory;
}

function phraseOf(ports: JobPorts, job: JobName): string {
  return jobOf(ports.plugins, job)?.model?.phrase ?? '';
}

function taskFileOf(ports: JobPorts, job: JobName): string {
  return ownValue(ports.config.jobTasks, job) ?? '';
}

export function sendPass(ports: JobPorts, input: PassInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-send-pass')(async (ctx) => {
    const record = slotOf(ports.state.get(), input.slot);
    if (record === undefined) return;
    const { run } = record;
    if (run === null) return;
    const self = leaseSelfOf(record);
    if (self === undefined) return;
    if (!(await ctx.use(ports.files.runs.exists(run.runDir, RUN_FILES.jobOrder)))) {
      await ctx.use(failPass(ports, { ...input, cause: 'resume' }));
      return;
    }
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

interface PassStart {
  readonly plugin: JobPlugin;
  readonly self: LeaseSelf;
  readonly runId: string;
  readonly runDir: string;
  readonly now: number;
}

function openPass(ports: JobPorts, input: PassInput, start: PassStart): Op<void, StateError> {
  return op<{ errors: StateError }>('job-open-pass')(async (ctx) => {
    const { plugin, self, runId, runDir, now } = start;
    if (plugin.model !== undefined && !(await ctx.use(settleBase(ports)))) {
      await ctx.use(failPass(ports, { ...input, cause: 'stand-on-main' }));
      return;
    }
    const passEndsAt = isoOf(now + passLimitMs(minutesOf(ports.intervals, self.job)));
    const prepared = await ctx.use(preparePass(ports, { ...start, endsAt: passEndsAt }));
    if (prepared.kind === 'failed') {
      await ctx.use(failPass(ports, { ...input, cause: prepared.cause }));
      return;
    }
    const { plan } = prepared;
    if (plan.kind === 'done') {
      const summary = oneLineOf(plan.summary, SUMMARY_MAX);
      const end = { outcome: 'completed', cause: undefined, summary, note: NO_NOTE } as const;
      await ctx.use(endPass(ports, { ...input, ...end }));
      return;
    }
    await ctx.use(
      writeJobOrder(ports, {
        job: self.job,
        agentId: self.agentId,
        model: self.model,
        runId,
        runDir,
        mainClone: ports.config.mainClone,
        taskFile: taskFileOf(ports, self.job),
        passEndsAt,
        logIssue: slotOf(ports.state.get(), input.slot)?.run?.issue ?? 0,
        inputs: plan.inputs,
      }),
    );
    await ctx.use(sendPass(ports, input));
  });
}

function jobSelfOf(
  ports: JobPorts,
  slot: string,
): { readonly record: SlotRecord; readonly self: LeaseSelf } | undefined {
  const record = slotOf(ports.state.get(), slot);
  if (record === undefined) return undefined;
  const self = leaseSelfOf(record, vendorPairOf(ports.plugins, record.role));
  if (self === undefined) return undefined;
  return { record, self };
}

export function runJob(ports: JobPorts, input: PassInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-run')(async (ctx) => {
    const opened = jobSelfOf(ports, input.slot);
    if (opened === undefined) return;
    const { record, self } = opened;
    const now = ports.clock.now();
    const runID = runIDOf(self.agentId, now);
    const held = await ctx.use(
      beatLease(ports, { self, memory: input.memory.lease, now, run: runID, force: true }),
    );
    if (held.kind !== 'held') return;
    const runDir = await ctx.use(ports.files.runs.make(runID));
    await ctx.use(begin(ports, { record, runId: runID, runDir, job: self.job, now }));
    const plugin = jobOf(ports.plugins, self.job);
    if (plugin === undefined) {
      await ctx.use(failPass(ports, { ...input, cause: 'code-fault' }));
      return;
    }
    await ctx.use(openPass(ports, input, { plugin, self, runId: runID, runDir, now }));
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
