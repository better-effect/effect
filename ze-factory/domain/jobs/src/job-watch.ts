import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES } from '@better-effect/zf-model/internal/constants.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { MAX_JOB_NUDGES, passLimitMs, passStartOf, recordOf } from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import { leaseSelfOf } from './job-lease.ts';
import { parseJobResult } from './job-order.ts';
import { endPass, failPass } from './job-pass.ts';
import { sendPass } from './job-run.ts';
import type { RunRecord } from '@better-effect/zf-model/internal/model.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

interface PassInput {
  readonly slot: string;
  readonly memory: JobMemory;
}

export function escPass(ports: JobPorts, slot: string): Op<void> {
  return op('job-esc')(async (ctx) => {
    const sent = await ctx.use(tried(ports.core.keys(slot, ['esc'])));
    if (!sent.ok)
      ports.log.event({ slot, event: 'esc-failed', detail: { why: sent.error.message } });
  });
}

function nudgeOnce(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-nudge')(async (ctx) => {
    if (run.nudges >= MAX_JOB_NUDGES) {
      await ctx.use(failPass(ports, { ...input, cause: 'no-result' }));
      return;
    }
    await ctx.use(
      patchSlot(ports.state, input.slot, (held) => ({
        ...held,
        run: held.run === null ? null : { ...held.run, nudges: held.run.nudges + 1 },
      })),
    );
    await ctx.use(
      ports.nudge({
        slot: input.slot,
        runId: run.runId,
        nudge: run.nudges + 1,
        resultFile: `${run.runDir}/${RUN_FILES.result}`,
      }),
    );
  });
}

function endTurn(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-end-turn')(async (ctx) => {
    const there = await ctx.use(ports.files.runs.exists(run.runDir, RUN_FILES.result));
    if (!there) {
      await ctx.use(nudgeOnce(ports, input, run));
      return;
    }
    const text = await ctx.use(ports.files.runs.read(run.runDir, RUN_FILES.result));
    const parsed = parseJobResult(text ?? '', run.runId);
    if (parsed.kind !== 'ok') {
      await ctx.use(failPass(ports, { ...input, cause: 'bad-result' }));
      return;
    }
    const { outcome, summary, note } = parsed.value;
    await ctx.use(endPass(ports, { ...input, outcome, cause: undefined, summary, note }));
  });
}

function overLimit(ports: JobPorts, run: RunRecord, minutes: number): boolean {
  const start = passStartOf(run.runId);
  return start !== undefined && ports.clock.now() - start >= passLimitMs(minutes);
}

function running(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-running')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    const self = record === undefined ? undefined : leaseSelfOf(record);
    if (self === undefined) return;
    if (overLimit(ports, run, ports.intervals.minutes[self.job])) {
      await ctx.use(escPass(ports, input.slot));
      await ctx.use(failPass(ports, { ...input, cause: 'pass-too-long' }));
      return;
    }
    const view = await ctx.use(ports.observe(input.slot));
    switch (view.kind) {
      case 'working':
      case 'blocked':
        return;
      case 'stuck':
        await ctx.use(escPass(ports, input.slot));
        await ctx.use(failPass(ports, { ...input, cause: 'stuck' }));
        return;
      case 'lost':
        await ctx.use(failPass(ports, { ...input, cause: 'session-lost' }));
        return;
      case 'turn-ended':
        await ctx.use(endTurn(ports, input, run));
        return;
      default:
        view satisfies never;
    }
  });
}

export function watchPass(ports: JobPorts, input: PassInput): Op<void, StateError> {
  return op<{ errors: StateError }>('job-watch-pass')(async (ctx) => {
    const record = recordOf(ports, input.slot);
    const run = record?.run;
    if (run === null || run === undefined) return;
    if (record?.phase === 'running') await ctx.use(running(ports, input, run));
    else if (record?.phase === 'ordered' || record?.phase === 'launched') {
      await ctx.use(sendPass(ports, input));
    }
  });
}
