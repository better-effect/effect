import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { HOME_FILES, isoOf } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import {
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_RUN,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { endingOf } from '../src/finish-common.ts';
import { ENDING_FILE, endingText, endingTimeOf } from '../src/finish-close-ending.ts';
import { KILLED_WINDOW_MS } from '../src/resume-requeue.ts';
import { stopKind } from '../src/stop.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const STOPPED_AT = SAMPLE_TIME - 5_000;
const PREPARE = 'prepare-failed: pnpm install --frozen-lockfile';
const GATE = 'gate-tool-fault: format';
const ENDING = endingOf({ outcome: 'failed', releaseReason: 'stopped', cause: PREPARE });

interface Case {
  readonly run?: Partial<RunRecord>;
  readonly text?: string | undefined;
}

function textAt(at: number, runID = SAMPLE_RUN): string {
  return endingText(runID, ENDING, isoOf(at));
}

async function started(input: Case): Promise<TestDeps> {
  const held = sampleRun({
    outcome: 'failed',
    cause: PREPARE,
    promptSentAt: null,
    claimCommentId: 70,
    ...input.run,
  });
  const state = sampleState({ slots: [sampleSlot({ phase: 'finishing', run: held })] });
  const parts = build({}, state);
  const data = { startId: state.startId, at: STOPPED_AT, pausedUntil: {}, queue: [] };
  await run(parts.files.runs.write(HOME, HOME_FILES.resume, JSON.stringify(data)));
  const text = 'text' in input ? input.text : textAt(STOPPED_AT - 3_000);
  if (text !== undefined) await run(parts.files.runs.write(held.runDir, ENDING_FILE, text));
  await drive(parts).tick();
  return parts;
}

function requeued(parts: TestDeps): boolean {
  return parts.log.events.some((event) => event.event === 'run-requeued');
}

describe('requeue of killed work: unit tests generated from this BDD description: Given a resume stop that killed a command of a run, When the runner starts again, Then a run that failed in its prepare just before the stop is claimed again (RSM-34) and a run whose gate broke then is finished again (RSM-35); When the failure is older, the claim is released, the cause is another one or the ending cannot be read, Then the run ends as stored (RSM-36, RSM-37); When the stop aborts a prepare that then reports a failure, Then the run stays claimed (RSM-38)', () => {
  it('[RSM-34] a prepare that failed 3 seconds before the stop is claimed again with no ending, and its prepare runs again (valid)', async () => {
    const parts = await started({});
    const slot = parts.cell.get().slots[0];
    expect(parts.steps.calls).toContain('prepareOrder');
    expect(slot?.phase).toBe('ordered');
    expect(slot?.run).toMatchObject({ outcome: null, cause: null, releaseReason: null });
    expect(parts.log.events.find((event) => event.event === 'run-requeued')?.detail).toMatchObject({
      phase: 'claimed',
      beforeStopMs: 3_000,
    });
  });

  it('[RSM-35] a gate that broke at the stop goes back to the finish of its result (valid)', async () => {
    const parts = await started({
      run: { cause: GATE, promptSentAt: isoOf(SAMPLE_TIME - 600_000) },
    });
    expect(parts.cell.get().slots[0]?.phase).toBe('finishing');
    expect(parts.cell.get().slots[0]?.run?.outcome).toBeNull();
  });

  it('[RSM-36] an old failure, a released claim, a session that worked and another cause end as stored (invalid)', async () => {
    const { finish } = sampleRun();
    const cases: readonly Case[] = [
      { text: textAt(STOPPED_AT - KILLED_WINDOW_MS - 1_000) },
      { run: { finish: { ...finish, released: true } } },
      { run: { promptSentAt: isoOf(SAMPLE_TIME - 600_000) } },
      { run: { cause: 'session-lost' } },
      { run: { outcome: 'stopped' } },
    ];
    for (const each of cases) expect(requeued(await started(each))).toBe(false);
  });

  it('[RSM-37] a missing, broken, foreign or old ending file gives no time and no requeue (exceptional)', async () => {
    const texts = [
      undefined,
      'broken',
      textAt(STOPPED_AT, 'other'),
      endingText(SAMPLE_RUN, ENDING),
    ];
    for (const text of texts) {
      expect(endingTimeOf(text, SAMPLE_RUN)).toBeUndefined();
      expect(requeued(await started({ text }))).toBe(false);
    }
  });

  it('[RSM-38] a prepare that the resume stop aborts and that then reports a failure leaves the run claimed (exceptional)', async () => {
    const state = sampleState({
      slots: [sampleSlot({ phase: 'claimed', run: sampleRun({ promptSentAt: null }) })],
    });
    const finished: string[] = [];
    const parts = build(
      {
        stopKind,
        prepareOrder: () =>
          op('killed-prepare')(async (ctx) => {
            await new Promise<void>((resolve) => {
              ctx.signal.addEventListener('abort', () => {
                resolve();
              });
            });
            return { kind: 'failed', cause: PREPARE, detail: '', worktree: undefined };
          }),
        finishRun: (input) => {
          finished.push(input.slot);
          return done({ kind: 'no-run' });
        },
      },
      state,
    );
    const driven = drive(parts);
    await driven.tick();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
    expect(driven.end()?.exit).toBe(76);
    expect(finished).toStrictEqual([]);
    expect(parts.cell.get().slots[0]).toMatchObject({ phase: 'claimed', run: { outcome: null } });
  });
});
