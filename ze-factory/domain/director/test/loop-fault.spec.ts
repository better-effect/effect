import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { RUN_FILES, StateError } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { patchSlot } from '@better-effect/zf-state';
import type { FinishRequest } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { SECOND, WATCH_MEMORY, build, drive, endsOnce } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const RUN = sampleRun();
const running = sampleSlot({ phase: 'running', run: RUN });

function broken(message: string) {
  return op<{ errors: StateError }>('finish-broken')(async (task) =>
    Promise.resolve(task.fail(new StateError({ message, file: 'x', problems: [message] }))),
  );
}

describe('loop fault: unit tests generated from this BDD description: Given a task of one slot that fails, When the state file can be written, Then that run ends as failed with the cause defect, a second fault of the run frees the slot and names the live claim, the other slots go on, and only a state file that cannot be written ends the runner', () => {
  it('[ADLP-32] a slot task that fails with a StateError finishes that run with the cause defect, and the runner and the other slot go on (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: (request) => {
          requests.push(request);
          if (requests.length === 1) return broken('disk is full');
          return op<{ errors: StateError }>('finish-and-free')(async (task) => {
            await task.use(
              patchSlot(parts.cell, request.slot, (slot) => ({
                ...slot,
                phase: 'free',
                run: null,
              })),
            );
            return { kind: 'no-run' as const };
          });
        },
      },
      sampleState({
        slots: [
          running,
          sampleSlot({ ...running, slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
        ],
      }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => requests.length >= 2)).toBe(true);
    expect(requests.map((request) => request.cause)).toStrictEqual([
      undefined,
      'defect: disk is full',
    ]);
    expect(driven.end()).toBeUndefined();
    const watched = parts.steps.calls.filter((call) => call === 'watchSlot').length;
    await driven.tick();
    expect(parts.steps.calls.filter((call) => call === 'watchSlot').length).toBeGreaterThan(
      watched,
    );
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(driven.end()?.reason).not.toBe('error');
  });

  it('[ADLP-33] a slot fault while the state file cannot be written ends the runner with exit 4 (exceptional)', async () => {
    const parts: TestDeps = build(
      {
        watchSlot: endsOnce(),
        finishRun: () => {
          parts.files.failNextWrite();
          return broken('disk is full');
        },
      },
      sampleState({ slots: [running] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(driven.end()?.exit).toBe(4);
    expect(driven.end()?.reason).toBe('error');
  });

  it('[ADLP-34] a second fault of the same run frees the slot, marks it needs-person, writes the ended file and names the live claim (exceptional)', async () => {
    const parts: TestDeps = build(
      {
        watchSlot: () => done({ kind: 'turn-ended' as const, memory: WATCH_MEMORY }),
        finishRun: () => broken('disk is full'),
      },
      sampleState({ slots: [running] }),
    );
    const driven = drive(parts);
    expect(await driven.until(() => parts.cell.get().slots[0]?.run === null)).toBe(true);
    const slot = parts.cell.get().slots[0];
    expect(slot?.phase).toBe('free');
    expect(slot?.session.state).toBe('needs-person');
    expect(parts.files.runFiles()[`${RUN.runDir}/${RUN_FILES.ended}`]).toContain(RUN.runId);
    const issue = String(RUN.issue);
    expect(parts.log.warnings).toContain(
      `mbp-worker-1: the run of #${issue} failed twice inside the runner. The slot waits for a person. The claim of #${issue} stays live until ${RUN.leaseUntil}.`,
    );
    expect(parts.log.events.some((event) => event.event === 'slot-abandoned')).toBe(true);
    expect(driven.end()).toBeUndefined();
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});
