import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { RUN_FILES, opMeter } from '@better-effect/zf-model';
import { SAMPLE_RUN, SAMPLE_RUN_DIR, SAMPLE_SLOT, sampleRun } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { finishBench, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';
import { build, drive, endsOnce, twoSlots } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';
import type { TestDeps } from './support/context.ts';

function times(parts: TestDeps) {
  return parts.log.events.filter((event) => event.event === 'op-times');
}

const RUNNING = Object.freeze({ phase: 'running' as const, run: sampleRun() });

describe('operation times of a slot: unit tests generated from this BDD description: Given a slot task, When it handles a result, Then one event op-times names the run and the time of each operation (OTL-01); When it only watches, Then no event is written (OTL-02); When an operation throws, Then the event is still written (OTL-03); Given a finish with a meter, When it ends, Then the event has each stage of the finish and each step of the close (OTL-04)', () => {
  it('[OTL-01] a handled result gives one event with the wait, the watch, the finish and the send (valid)', async () => {
    const parts = build(
      {
        watchSlot: endsOnce(),
        finishRun: () =>
          done({
            kind: 'follow-up',
            followUp: { kind: 'gate', runId: SAMPLE_RUN, round: 1, file: '/f' },
          }),
      },
      twoSlots({ ...RUNNING }),
    );
    await run(parts.files.runs.write(SAMPLE_RUN_DIR, RUN_FILES.result, '{}'));
    const driven = drive(parts);
    expect(await driven.until(() => times(parts).length > 0)).toBe(true);
    expect(times(parts)[0]).toMatchObject({ runId: SAMPLE_RUN });
    const steps = times(parts)[0]?.detail?.['steps'];
    expect(Object.keys(steps ?? {}).toSorted()).toStrictEqual([
      'finish',
      'result-wait',
      'send',
      'watch',
    ]);
  });

  it('[OTL-02] a watch that keeps the run writes no event (invalid)', async () => {
    const parts = build({}, twoSlots({ ...RUNNING }));
    const driven = drive(parts);
    await driven.tick();
    await driven.tick();
    expect(times(parts)).toStrictEqual([]);
  });

  it('[OTL-03] a finish that throws still leaves its time (exceptional)', async () => {
    const parts = build(
      {
        watchSlot: endsOnce(),
        finishRun: () => async () => Promise.reject(new TypeError('broken')),
      },
      twoSlots({ ...RUNNING }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => times(parts).length > 0)).toBe(true);
    expect(times(parts)[0]?.detail?.['steps']).toHaveProperty('finish');
  });

  it('[OTL-04] the finish times each stage and each close step into the meter of its slot (valid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [
        { kind: 'comment', on: 'issue', marker: 'needs-a-person', bodyFile: 'bodies/ask.md' },
        { kind: 'add-label', label: 'wait:owner' },
      ],
      result: { outcome: 'completed', releaseReason: 'done' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, { 'bodies/ask.md': 'NEEDS-HUMAN' });
    const meter = opMeter(() => bench.clock.now());
    const deps = {
      ...bench.deps,
      meterOf: (slot: string) => (slot === SAMPLE_SLOT ? meter : undefined),
    };
    await run(finishRun(deps, { slot: SAMPLE_SLOT, from: 'result', stopping: 'none' }));
    const names = Object.keys(meter.steps());
    expect(names).toContain('finish:ownership');
    expect(names).toContain('finish:effects');
    expect(names).toContain('effects:1:add-label');
    expect(names).toContain('close:release');
    expect(names).toContain('close:worktrees');
  });
});
