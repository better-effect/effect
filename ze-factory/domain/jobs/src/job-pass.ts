import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  CORE_LABELS,
  MINUTE_MS,
  NO_LIMIT,
  causeNoted,
  causesCleared,
  holdLifted,
  isCodeHarness,
  isoOf,
  traceClassOf,
} from '@better-effect/zf-model';
import type { Usage, StateError, JSONValue, SlotRecord } from '@better-effect/zf-model';
import { isUncountedCause } from '@better-effect/zf-claims';
import { releaseLease } from './job-beat.ts';
import { passStartOf } from './job-kit.ts';
import type { EndInput, JobMemory, JobPorts, PassCause } from './job-kit.ts';
import { leaseSelfOf } from './job-lease.ts';
import { postJobTrace } from './job-trace.ts';
import type { Log } from '@better-effect/zf-ports';
import { holdsOf, parkSlot, patchSlot, slotOf, updateHolds } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';

function failedInRowAfter(record: SlotRecord, input: EndInput): number {
  if (input.outcome === 'completed') return 0;
  return isUncountedCause(input.cause) ? record.failedInRow : record.failedInRow + 1;
}

function causesAfter(record: SlotRecord, input: EndInput): SlotRecord {
  if (input.outcome === 'completed') return causesCleared(record);
  return isUncountedCause(input.cause)
    ? record
    : causeNoted(record, traceClassOf('failed', input.cause));
}

function passesTripped(record: SlotRecord, limit: number): boolean {
  return limit === NO_LIMIT
    ? typeof record.repeatedCause === 'string'
    : record.failedInRow >= limit;
}

function tripText(record: SlotRecord, limit: number): string {
  return limit === NO_LIMIT
    ? `The failure ${record.repeatedCause ?? 'unrecognized'} of ${record.role} came back with no good pass between.`
    : `${String(limit)} failed passes of ${record.role} in a row.`;
}

function nextAfter(record: SlotRecord, now: number): string {
  const due = record.nextPickAt === null ? 0 : Date.parse(record.nextPickAt);
  return record.nextPickAt !== null && due >= now ? record.nextPickAt : isoOf(now);
}

function closeRecord(ports: JobPorts, input: EndInput, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('job-close-record')(async (ctx) => {
    await ctx.use(
      patchSlot(ports.state, input.slot, (record) => ({
        ...causesAfter(record, input),
        phase: 'free',
        run:
          record.run === null
            ? null
            : {
                ...record.run,
                outcome: input.outcome,
                cause: input.cause ?? null,
                promptSentAt: null,
                nudges: 0,
              },
        runsDone: record.runsDone + 1,
        failedInRow: failedInRowAfter(record, input),
        nextPickAt: nextAfter(record, now),
      })),
    );
  });
}

function lifted(ports: JobPorts, slot: string): Op<void, StateError> {
  return op<{ errors: StateError }>('job-unpark')(async (ctx) => {
    const scope = `slot:${slot}` as const;
    const open = holdsOf(ports.state.get()).find(
      (each) => each.scope === scope && each.cause === 'job-passes',
    );
    if (open === undefined) return;
    await ctx.use(
      updateHolds(ports.state, (holds) => holdLifted(holds, { scope, cause: 'job-passes' })),
    );
    ports.log.event({
      slot,
      event: 'slot-unparked',
      detail: { scope, cause: 'job-passes', attempt: open.attempt },
    });
  });
}

function endSession(ports: JobPorts, slot: string): Op<void, StateError> {
  return op<{ errors: StateError }>('job-end-session')(async (ctx) => {
    const record = slotOf(ports.state.get(), slot);
    if (record === undefined || isCodeHarness(record.harness)) return;
    await ctx.use(ports.clear(slot, `Job order ${record.run?.runId ?? ''}`));
  });
}

function hasUsage(record: SlotRecord, start: number | undefined): boolean {
  return start !== undefined && !isCodeHarness(record.harness);
}

function trip(ports: JobPorts, input: EndInput, record: SlotRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-trip')(async (ctx) => {
    await ctx.use(endSession(ports, input.slot));
    const failed = tripText(record, ports.failedPasses);
    await ctx.use(
      parkSlot(ports.state, {
        slot: input.slot,
        cause: 'job-passes',
        evidence: failed,
        now: ports.clock.now(),
        policy: ports.parkPolicy,
      }),
    );
    const parked = holdsOf(ports.state.get()).find(
      (each) => each.scope === `slot:${input.slot}` && each.cause === 'job-passes',
    );
    ports.log.warn(
      `agent-director: ${input.slot}: ${failed} The slot rests until ${parked?.nextProbeAt ?? 'its wait ends'}.`,
    );
    ports.log.event({
      slot: input.slot,
      event: 'slot-parked',
      detail: {
        scope: `slot:${input.slot}`,
        cause: 'job-passes',
        attempt: parked?.attempt ?? 1,
        nextProbeAt: parked?.nextProbeAt ?? '',
        evidence: failed,
      },
    });
    await ctx.use(
      settle(ports.core.label(input.slot, { [CORE_LABELS.summary]: 'parked: job-passes' })),
    );
    const self = leaseSelfOf(record);
    if (self === undefined) return;
    const now = ports.clock.now();
    await ctx.use(releaseLease(ports, { self, memory: input.memory.lease, now }));
  });
}

function endDetail(facts: {
  readonly record: SlotRecord;
  readonly input: EndInput;
  readonly now: number;
  readonly start: number | undefined;
  readonly usage: Usage | undefined;
}): Readonly<Record<string, JSONValue>> {
  const { record, input, now, start, usage } = facts;
  return {
    job: record.role,
    outcome: input.outcome,
    cause: input.cause ?? null,
    minutes: start === undefined ? 0 : Math.round((now - start) / MINUTE_MS),
    usage:
      usage === undefined
        ? null
        : {
            tokens: usage.tokens,
            tokensIn: usage.tokensIn,
            tokensCached: usage.tokensCached,
            tokensOut: usage.tokensOut,
            cost: usage.cost,
            price: usage.price,
            usage: usage.usage,
          },
    summary: input.summary,
    note: input.note,
  };
}

export function endPass(ports: JobPorts, input: EndInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-end-pass')(async (ctx) => {
    const before = slotOf(ports.state.get(), input.slot);
    const run = before?.run;
    if (before === undefined || run === null || run === undefined) return;
    const now = ports.clock.now();
    input.memory.blocked.delete(run.runId);
    const start = passStartOf(run.runId);
    const usage = hasUsage(before, start)
      ? await ctx.use(ports.usageOf({ slot: input.slot, run, endedAt: now }))
      : undefined;
    ports.log.event({
      slot: input.slot,
      runId: run.runId,
      event: 'pass-ended',
      detail: endDetail({ record: before, input, now, start, usage }),
    });
    if (usage !== undefined) {
      await ctx.use(
        postJobTrace(ports, { record: before, run, input, now, usage, memory: input.memory }),
      );
    }
    await ctx.use(closeRecord(ports, input, now));
    if (input.outcome === 'completed') await ctx.use(lifted(ports, input.slot));
    const after = slotOf(ports.state.get(), input.slot);
    if (after !== undefined && passesTripped(after, ports.failedPasses)) {
      await ctx.use(trip(ports, input, after));
      return;
    }
    await ctx.use(endSession(ports, input.slot));
  });
}

export function failPass(
  ports: JobPorts,
  input: { readonly slot: string; readonly memory: JobMemory; readonly cause: PassCause },
): Op<void, StateError> {
  return endPass(ports, {
    slot: input.slot,
    memory: input.memory,
    outcome: 'failed',
    cause: input.cause,
    summary: input.cause,
    note: 'none',
  });
}

export function abandonPass(
  state: StateCell,
  log: Log,
  input: { readonly slot: string; readonly now: number; readonly cause: PassCause },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-abandon-pass')(async (ctx) => {
    const record = slotOf(state.get(), input.slot);
    if (record === undefined || record.run === null) return;
    log.event({
      slot: input.slot,
      runId: record.run.runId,
      event: 'pass-ended',
      detail: { job: record.role, outcome: 'failed', cause: input.cause, at: isoOf(input.now) },
    });
    await ctx.use(patchSlot(state, input.slot, (held) => ({ ...held, phase: 'free' })));
  });
}
