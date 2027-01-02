import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { MINUTE_MS, RUN_FILES, tried } from '@better-effect/zf-model';
import type { ResultInvalid, StateError, RunRecord } from '@better-effect/zf-model';
import {
  BLOCKED_PASS_MS,
  MAX_JOB_NUDGES,
  RESULT_PROBLEMS_FILE,
  minutesOf,
  passLimitMs,
  passStartOf,
} from './job-kit.ts';
import type { JobMemory, JobPorts } from './job-kit.ts';
import { leaseSelfOf } from './job-lease.ts';
import { oneLineOf } from '@better-effect/zf-job-contract';
import { parseJobResult } from './job-order.ts';
import { resultRules } from './job-order-text.ts';
import { endPass, failPass } from './job-pass.ts';
import { sendPass } from './job-run.ts';
import { patchSlot, slotOf } from '@better-effect/zf-state';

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

function sendNudge(
  ports: JobPorts,
  input: PassInput,
  facts: { readonly run: RunRecord; readonly problemsFile?: string },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-send-nudge')(async (ctx) => {
    const { run, problemsFile } = facts;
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
        ...(problemsFile === undefined ? {} : { problemsFile }),
      }),
    );
  });
}

function nudgeOnce(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-nudge')(async (ctx) => {
    if (run.nudges >= MAX_JOB_NUDGES) {
      await ctx.use(failPass(ports, { ...input, cause: 'no-result' }));
      return;
    }
    await ctx.use(sendNudge(ports, input, { run }));
  });
}

export const PROBLEMS_SHOWN = 5;
export const PROBLEM_MAX = 200;
export const INVALID_EVENT = 'job-result-invalid';

function problemsText(problems: readonly string[], runID: string): string {
  return [
    '# Your result file is not valid',
    '',
    'The runner read result.json and found these problems:',
    ...problems.map((problem) => `- ${problem}`),
    '',
    'Write the file again, then end the turn.',
    ...resultRules(runID),
    '',
  ].join('\n');
}

function repairResult(
  ports: JobPorts,
  input: PassInput,
  facts: { readonly run: RunRecord; readonly error: ResultInvalid },
): Op<void, StateError> {
  return op<{ errors: StateError }>('job-repair-result')(async (ctx) => {
    const { run, error } = facts;
    const problems = error.problems
      .slice(0, PROBLEMS_SHOWN)
      .map((problem) => oneLineOf(problem, PROBLEM_MAX));
    ports.log.event({
      slot: input.slot,
      runId: run.runId,
      event: INVALID_EVENT,
      detail: { problems },
    });
    if (run.nudges >= MAX_JOB_NUDGES) {
      await ctx.use(failPass(ports, { ...input, cause: 'bad-result' }));
      return;
    }
    await ctx.use(
      ports.files.runs.write(run.runDir, RESULT_PROBLEMS_FILE, problemsText(problems, run.runId)),
    );
    await ctx.use(
      sendNudge(ports, input, { run, problemsFile: `${run.runDir}/${RESULT_PROBLEMS_FILE}` }),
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
      await ctx.use(repairResult(ports, input, { run, error: parsed.error }));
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

function blockedFor(ports: JobPorts, input: PassInput, run: RunRecord): number {
  const now = ports.clock.now();
  const since = input.memory.blocked.get(run.runId) ?? now;
  input.memory.blocked.set(run.runId, since);
  return now - since;
}

function blocked(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-blocked')(async (ctx) => {
    const waited = blockedFor(ports, input, run);
    const dialog =
      ports.answerDialog === undefined
        ? undefined
        : await ctx.use(ports.answerDialog({ slot: input.slot }));
    if (dialog?.kind !== 'failed' && waited < BLOCKED_PASS_MS) return;
    ports.log.event({
      slot: input.slot,
      runId: run.runId,
      event: 'job-blocked-dialog',
      detail: { minutes: Math.round(waited / MINUTE_MS), answered: dialog?.kind ?? null },
    });
    input.memory.blocked.delete(run.runId);
    await ctx.use(escPass(ports, input.slot));
    await ctx.use(failPass(ports, { ...input, cause: 'blocked-dialog' }));
  });
}

function running(ports: JobPorts, input: PassInput, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('job-running')(async (ctx) => {
    const record = slotOf(ports.state.get(), input.slot);
    const self = record === undefined ? undefined : leaseSelfOf(record);
    if (self === undefined) return;
    if (overLimit(ports, run, minutesOf(ports.intervals, self.job))) {
      await ctx.use(escPass(ports, input.slot));
      await ctx.use(failPass(ports, { ...input, cause: 'pass-too-long' }));
      return;
    }
    const view = await ctx.use(ports.observe(input.slot));
    if (view.kind !== 'blocked') input.memory.blocked.delete(run.runId);
    switch (view.kind) {
      case 'working':
        return;
      case 'blocked':
        await ctx.use(blocked(ports, input, run));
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
    const record = slotOf(ports.state.get(), input.slot);
    const run = record?.run;
    if (run === null || run === undefined) return;
    if (record?.phase === 'running') await ctx.use(running(ports, input, run));
    else if (record?.phase === 'ordered' || record?.phase === 'launched') {
      await ctx.use(sendPass(ports, input));
    }
  });
}
