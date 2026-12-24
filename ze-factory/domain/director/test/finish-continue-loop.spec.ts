import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { finishBench, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishResult } from '../src/finish-types.ts';
import type { Steps } from '../src/steps.ts';
import { SECOND, WATCH_MEMORY, build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const FIRST_RUN = sampleRun();
const first = sampleSlot({ phase: 'running', run: FIRST_RUN });

const SEED: FinishSeed = {
  state: 'plan',
  effects: [],
  noReleaseReason: true,
  result: { outcome: 'paused', step: 'check' },
  continued: {
    kind: 'refused',
    why: 'not eligible: the label moved',
    held: 'paused-run',
    side: 'item',
  },
};

describe('refused continuation inside the loop: unit tests generated from this BDD description: Given two slots and a paused run in the first one whose continuation the claims port refuses, When the loop finishes the first slot through the real finish, Then that run ends failed with continue-refused, the second slot is still watched afterwards, and the runner does not end', () => {
  it('[FCL-01] a refused continuation ends that run only: the runner and the other slot go on (exceptional)', async () => {
    const bench = finishBench(SEED);
    await prepareFiles(bench, SEED);
    const results: FinishResult[] = [];
    const watched: string[] = [];
    const watchSlot: Steps['watchSlot'] = (input) => {
      watched.push(input.slot);
      return done(
        input.slot === first.slot && !watched.slice(0, -1).includes(first.slot)
          ? { kind: 'turn-ended', memory: WATCH_MEMORY }
          : { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 },
      );
    };
    const parts = build(
      {
        watchSlot,
        finishRun: (request) =>
          op<{ errors: StateError }>('finish-real')(async (task) => {
            if (request.slot !== first.slot) return { kind: 'no-run' as const };
            const result = await task.use(finishRun(bench.deps, request));
            results.push(result);
            return result;
          }),
      },
      sampleState({
        slots: [
          first,
          sampleSlot({
            ...first,
            slot: SECOND,
            agentId: 'octo/mbp/mbp-worker-2',
            run: { ...FIRST_RUN, runId: 'run-2', issue: 4000 },
          }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => results.length >= 1)).toBe(true);
    const seen = watched.length;
    await driven.tick();
    await driven.tick();
    expect(results[0]).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(
      bench.log.events.filter((event) => event.event === 'run-ended').map((event) => event.detail),
    ).toMatchObject([{ cause: 'continue-refused: not eligible: the label moved' }]);
    expect(driven.end()).toBeUndefined();
    expect(driven.failure()).toBeUndefined();
    expect(watched.slice(seen).filter((slot) => slot === SECOND).length).toBeGreaterThan(0);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(driven.end()?.reason).not.toBe('error');
  });
});
