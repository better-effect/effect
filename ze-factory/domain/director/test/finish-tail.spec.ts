import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { StateError } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN, SAMPLE_RUN_DIR, sampleRun } from '@better-effect/zf-testkit';
import { patchSlot } from '@better-effect/zf-state';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps, FinishRequest } from '../src/finish-types.ts';
import {
  TAIL_DONE_FILE,
  TAIL_FILE,
  tailKey,
  tailText,
  TRACE_PENDING_FILE,
} from '../src/finish-tail.ts';
import { finishBench, GREEN_READY_BODIES, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    ...patch,
  };
}

async function started(patch: FinishSeed = {}): Promise<FinishBench> {
  const seed = seedOf(patch);
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  return bench;
}

function on(bench: FinishBench, patch: Partial<FinishDeps> = {}): FinishDeps {
  return { ...bench.deps, detachTail: true, ...patch };
}

async function finish(bench: FinishBench, deps: FinishDeps, request: Partial<FinishRequest> = {}) {
  const outcome = await run(
    finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none', ...request }),
  );
  return outcome.kind === 'ok' ? outcome.value : { kind: 'wait' as const, why: outcome.kind };
}

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE'));
}

function events(bench: FinishBench, name: string) {
  return bench.log.events.filter((event) => event.event === name);
}

function tailWork(bench: FinishBench): Op<void, StateError> | undefined {
  return bench.later.find((entry) => entry.key === tailKey(SAMPLE_RUN))?.work;
}

async function has(bench: FinishBench, name: string): Promise<boolean> {
  const found = await run(bench.files.runs.exists(SAMPLE_RUN_DIR, name));
  return found.kind === 'ok' && found.value;
}

function slotOf(bench: FinishBench) {
  return bench.cell.get().slots.find((slot) => slot.slot === bench.input.slot);
}

async function tailRun(bench: FinishBench): Promise<string> {
  const work = tailWork(bench);
  if (work === undefined) return 'no-tail';
  const done = await run(work);
  return done.kind;
}

describe('finish tail: unit tests generated from this BDD description: Given a run that is accepted, released and whose session has ended, When the switch finishTail.detach is on, Then the slot is free before the TRACE is posted, the tail posts the TRACE with the real usage, renames tail.json to tail-done.json and logs run-ended and tail-ended once (FTL-01, FTL-02), and the next run of the slot is not touched by the tail (FTL-03); When the switch is off or the run is paused, drained or not released, Then the order of the steps is the present one and no tail starts (FTL-04, FTL-05), and the session end never moves to the tail (FTL-06); When a tail step throws, Then the event tail-step-failed is written and the tail still ends with the slot unaffected (FTL-07); When the tail record cannot be written, Then the finish falls back to the present order (FTL-08); When a stop now aborts the tail, Then tail.json stays for the next start (FTL-09)', () => {
  it('[FTL-01] the slot is free before the TRACE post and the tail record is on disk (valid)', async () => {
    const bench = await started();
    const end = await finish(bench, on(bench));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
    expect(slotOf(bench)).toMatchObject({ run: null, phase: 'free' });
    expect(traces(bench)).toStrictEqual([]);
    expect(bench.later.map((entry) => entry.key)).toStrictEqual([tailKey(SAMPLE_RUN)]);
    expect(await has(bench, TAIL_FILE)).toBe(true);
    expect(await has(bench, TRACE_PENDING_FILE)).toBe(true);
    expect(events(bench, 'tail-started').map((event) => event.runId)).toStrictEqual([SAMPLE_RUN]);
    expect(events(bench, 'run-ended')).toStrictEqual([]);
  });

  it('[FTL-02] the tail posts one TRACE with the usage, renames its record and logs run-ended and tail-ended once (valid)', async () => {
    const bench = await started();
    await finish(bench, on(bench));
    expect(await tailRun(bench)).toBe('ok');
    expect(traces(bench)).toHaveLength(1);
    expect(traces(bench)[0]).toContain(`run=${SAMPLE_RUN}`);
    expect(await has(bench, TAIL_FILE)).toBe(false);
    expect(await has(bench, TAIL_DONE_FILE)).toBe(true);
    const ended = events(bench, 'run-ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.detail).toMatchObject({ outcome: 'completed', tokens: 100 });
    const tail = events(bench, 'tail-ended');
    expect(tail).toHaveLength(1);
    const detail = tail[0]?.detail ?? {};
    expect(detail).toMatchObject({ runId: SAMPLE_RUN, posted: 'posted', recovered: false });
    expect(['usageMs', 'postMs', 'totalMs'].map((key) => typeof detail[key])).toStrictEqual([
      'number',
      'number',
      'number',
    ]);
    expect(events(bench, 'trace-posted')).toHaveLength(1);
  });

  it('[FTL-03] the next run of the slot starts while the tail waits, and the tail never patches it (valid)', async () => {
    const bench = await started();
    await finish(bench, on(bench));
    const next = sampleRun({ runId: 'octo/mbp/mbp-worker-1@20261218T110000Z', issue: 7 });
    await run(
      patchSlot(bench.cell, bench.input.slot, (slot) => ({ ...slot, run: next, phase: 'running' })),
    );
    expect(await tailRun(bench)).toBe('ok');
    expect(slotOf(bench)).toMatchObject({ phase: 'running', run: next });
    expect(traces(bench)).toHaveLength(1);
  });

  it('[FTL-04] the switch off keeps the present order: the TRACE is posted while the slot is finishing (invalid)', async () => {
    const bench = await started();
    let phase: string | undefined;
    bench.tracker.before('postComment', () => {
      phase = slotOf(bench)?.phase;
    });
    const end = await finish(bench, bench.deps);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(phase).toBe('finishing');
    expect(traces(bench)).toHaveLength(1);
    expect(bench.later.some((entry) => entry.key.startsWith('tail:'))).toBe(false);
    expect(await has(bench, TAIL_FILE)).toBe(false);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTL-05] a drain, a stop signal and a run with no release keep the TRACE in the slot (invalid)', async () => {
    const drained = await started();
    await finish(drained, on(drained), { stopping: 'drain' });
    const signalled = await started();
    signalled.flags.stopping = true;
    await finish(signalled, on(signalled));
    const unreleased = await started({ run: { leaseUntil: '2026-12-18T09:00:00Z' } });
    unreleased.tracker.failNext('deleteRef', 'permission-denied');
    const end = await finish(unreleased, on(unreleased));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    for (const bench of [drained, signalled, unreleased]) {
      expect(bench.later.some((entry) => entry.key.startsWith('tail:'))).toBe(false);
      expect(traces(bench)).toHaveLength(1);
      expect(events(bench, 'tail-started')).toStrictEqual([]);
    }
  });

  it('[FTL-06] the session end and the transcript capture run in the slot, never in the tail (invalid)', async () => {
    const bench = await started();
    await finish(bench, on(bench));
    expect(bench.timeline[0]).toBe('endSession');
    expect(bench.ended).toStrictEqual([
      { slot: bench.input.slot, transcript: `${SAMPLE_RUN_DIR}/transcript.txt` },
    ]);
    await tailRun(bench);
    expect(bench.ended).toHaveLength(1);
    expect(bench.timeline.filter((line) => line === 'endSession')).toHaveLength(1);
  });

  it('[FTL-07] a usage read that throws writes tail-step-failed, the tail still posts and the slot stays free (exceptional)', async () => {
    const bench = await started();
    const deps = on(bench, {
      usageOf: () => op('broken-usage')(async () => Promise.resolve(panic('telemetry broke'))),
    });
    await finish(bench, deps);
    const work = bench.later[0]?.work;
    expect(work === undefined ? 'none' : (await run(work)).kind).toBe('ok');
    expect(events(bench, 'tail-step-failed').map((event) => event.detail?.['step'])).toStrictEqual([
      'usage',
    ]);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')[0]?.detail).toMatchObject({ tokens: null });
    expect(slotOf(bench)).toMatchObject({ run: null, phase: 'free' });
  });

  it('[FTL-08] a tail record that cannot be written falls back to the TRACE in the slot (exceptional)', async () => {
    const bench = await started();
    const files = bench.deps.files;
    const deps = on(bench, {
      files: {
        ...files,
        write: (dir: string, name: string, text: string) =>
          name === TAIL_FILE ? panic('disk full') : files.write(dir, name, text),
      },
    });
    const end = await finish(bench, deps);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(events(bench, 'tail-unwritten')).toHaveLength(1);
    expect(bench.later.some((entry) => entry.key.startsWith('tail:'))).toBe(false);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTL-09] a stop now that aborts the tail leaves tail.json and logs no run-ended (exceptional)', async () => {
    const bench = await started();
    await finish(bench, on(bench));
    const work = tailWork(bench);
    const signal = AbortSignal.abort('stop now');
    const done = work === undefined ? undefined : await run(work, {}, { signal });
    expect(done?.kind).toBe('aborted');
    expect(await has(bench, TAIL_FILE)).toBe(true);
    expect(traces(bench)).toStrictEqual([]);
    expect(events(bench, 'run-ended')).toStrictEqual([]);
  });

  it('[FTL-10] a done tail does nothing when it runs a second time (exceptional)', async () => {
    const bench = await started();
    await finish(bench, on(bench));
    await tailRun(bench);
    await tailRun(bench);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
    expect(tailText({ v: 1, made: false, noWrite: false, facts: FACTS })).toContain('"v": 1');
  });
});

const FACTS = {
  slot: 'mbp-worker-1',
  runId: SAMPLE_RUN,
  issue: SAMPLE_ISSUE,
  outcome: 'completed',
  cause: null,
  reason: null,
  at: '2026-12-18T10:10:00.000Z',
  state: 'plan',
  harness: 'claude',
  model: 'claude-opus-5-5',
  minutes: 10,
};
