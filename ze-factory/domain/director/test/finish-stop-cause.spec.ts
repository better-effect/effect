import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { STOP_CAUSE, stopCauseOf } from '@better-effect/zf-model';
import type { StopSource } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

async function stoppedBy(signal: StopSource, cause: string = STOP_CAUSE): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
  };
  const made = finishBench(seed);
  const deps = { ...made.deps, stopCause: () => stopCauseOf(signal) };
  const bench = { ...made, deps };
  bench.flags.stopping = signal.kind !== 'none';
  await prepareFiles(bench, seed);
  await runFinish(bench, {
    from: 'release',
    outcome: 'stopped',
    cause,
    stopping: signal.kind === 'now' ? 'now' : 'drain',
  });
  return bench;
}

const traceOf = (bench: FinishBench): string =>
  bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
const endedOf = (bench: FinishBench): unknown =>
  bench.log.events.find((event) => event.event === 'run-ended')?.detail;

describe('the cause of a stopped run: unit tests generated from this BDD description: Given a run that the stop of the runner ends, When the signal comes from a self update, Then the trace and the event name the self update and the item gets no cooldown (FSC-01), when it comes from a person the cause of a person stays (FSC-02), and a stopped run with a cause of its own keeps it (FSC-03)', () => {
  it('[FSC-01] a run that the limit of the self update drain cut names that limit in the trace and in the event, with no cooldown (valid)', async () => {
    const bench = await stoppedBy({ kind: 'now', reason: 'self-update' });
    expect(traceOf(bench)).toContain('cause: self-update-drain-timeout');
    expect(traceOf(bench)).toContain('class=runner-stop');
    expect(endedOf(bench)).toMatchObject({ cause: 'self-update-drain-timeout' });
    expect(bench.cell.get().cooldowns).toStrictEqual([]);
    expect(bench.cell.get().slots[0]?.failedInRow).toBe(0);
  });

  it('[FSC-02] a stop now of a person keeps the cause of a person (invalid)', async () => {
    const bench = await stoppedBy({ kind: 'now', reason: 'now' });
    expect(traceOf(bench)).toContain('cause: stopped-by-a-person');
    expect(traceOf(bench)).toContain('class=stopped-by-person');
  });

  it('[FSC-03] a stopped run with a cause of its own keeps it, and a signal that was lifted leaves the cause as it is (exceptional)', async () => {
    const own = await stoppedBy({ kind: 'drain', reason: 'self-update' }, 'pr-cap');
    expect(traceOf(own)).toContain('cause: pr-cap');
    const lifted = await stoppedBy({ kind: 'none', reason: undefined });
    expect(traceOf(lifted)).toContain('cause: stopped-by-a-person');
  });
});
