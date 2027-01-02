import { describe, expect, it } from '@rstest/core';
import { freshTiming } from '@better-effect/zf-model';
import type { StepMark } from '@better-effect/zf-model';
import { sampleRun } from '@better-effect/zf-testkit';
import { runRecordLines } from '../src/run-record.ts';

const NOW = Date.UTC(2026, 11, 18, 10, 30, 0);
const RUN = 'octo/mbp/mbp-worker-1@20261218T100000Z';

describe('run record: unit tests generated from this BDD description: Given the run record of a run with or without a timing, When the record lines of its trace are built, Then each field comes from the run record and the clock, a run with no timing prints unknown and no steps, and a bad run stamp gives claimed unknown', () => {
  it('[ADRR-01] builds the record and the steps from the timing of the run (valid)', () => {
    const timing = {
      ...freshTiming('claim-an-item', '2026-12-18T10:00:00Z'),
      stageSince: '2026-12-18T09:00:00Z',
      round: 2,
      agentMs: 90_400,
      gatesMs: 12_000,
      heavyWaitMs: 4000,
      refusedGate: 'preflight',
    };
    const lines = runRecordLines({
      run: sampleRun({ runId: RUN, issue: 3611, timing }),
      stage: 'green',
      harness: 'claude',
      failureClass: 'gate-refused',
      now: NOW,
    });
    expect(lines).toStrictEqual({
      record: {
        issue: 3611,
        stage: 'green',
        round: 2,
        harness: 'claude',
        stageSince: '2026-12-18T09:00:00Z',
        claimed: '2026-12-18T10:00:00Z',
        ended: '2026-12-18T10:30:00Z',
        agentS: 90,
        gatesS: 12,
        heavyWaitS: 4,
        failureClass: 'gate-refused',
        gate: 'preflight',
      },
      steps: [{ step: 'claim-an-item', seconds: 1800 }],
    });
  });

  it('[ADRR-02] a run with no timing prints unknown for each measured time and no steps (exceptional)', () => {
    const lines = runRecordLines({
      run: sampleRun({ runId: RUN, issue: 3611 }),
      stage: 'sweep',
      harness: 'codex',
      failureClass: 'none',
      now: NOW,
    });
    expect(lines.record).toStrictEqual({
      issue: 3611,
      stage: 'sweep',
      round: 'unknown',
      harness: 'codex',
      stageSince: 'unknown',
      claimed: '2026-12-18T10:00:00Z',
      ended: '2026-12-18T10:30:00Z',
      agentS: 'unknown',
      gatesS: 'unknown',
      heavyWaitS: 'unknown',
      failureClass: 'none',
      gate: 'none',
    });
    expect(lines.steps).toStrictEqual([]);
  });

  it('[ADRR-34] a wait above the wall time of the run prints the seconds from claimed to ended, and an unknown claim sets no bound (invalid, exceptional)', () => {
    const waitOf = (runId: string, steps: readonly StepMark[]) =>
      runRecordLines({
        run: sampleRun({
          runId,
          timing: { ...freshTiming('a', 'x'), heavyWaitMs: 9_000_000, steps },
        }),
        stage: 'red-review',
        harness: 'claude',
        failureClass: 'none',
        now: NOW + 900,
      }).record.heavyWaitS;
    expect(waitOf(RUN, [{ step: 'a', at: '2026-12-18T10:00:00.400Z' }])).toBe(1800);
    expect(waitOf('no stamp', [])).toBe(9000);
  });

  it('[ADRR-03] a timing with no order gives round none and stage-since unknown, and a run id with no stamp and no timing gives claimed unknown (invalid)', () => {
    const lines = runRecordLines({
      run: sampleRun({
        runId: 'no stamp',
        timing: { ...freshTiming('job-lease', 'x'), steps: [] },
      }),
      stage: 'sweep',
      harness: 'codex',
      failureClass: 'none',
      now: NOW,
    });
    expect(lines.record).toMatchObject({
      round: 'none',
      stageSince: 'unknown',
      claimed: 'unknown',
      agentS: 0,
    });
  });

  it('[ADRR-04] two runs of one tick with the same stamp in their run ids print the time of their own first step as claimed, and their steps sum to ended minus claimed (valid)', () => {
    const lineOf = (at: string) =>
      runRecordLines({
        run: sampleRun({
          runId: RUN,
          issue: 3611,
          timing: {
            ...freshTiming('claim-an-item', at),
            steps: [
              { step: 'claim-an-item', at },
              { step: 'write-the-code', at: '2026-12-18T10:05:00Z' },
            ],
          },
        }),
        stage: 'green',
        harness: 'claude',
        failureClass: 'none',
        now: NOW,
      });
    const early = lineOf('2026-12-18T10:01:12Z');
    const late = lineOf('2026-12-18T10:03:41Z');
    expect(early.record.claimed).toBe('2026-12-18T10:01:12Z');
    expect(late.record.claimed).toBe('2026-12-18T10:03:41Z');
    expect(early.steps).toStrictEqual([
      { step: 'claim-an-item', seconds: 228 },
      { step: 'write-the-code', seconds: 1500 },
    ]);
    expect(late.steps).toStrictEqual([
      { step: 'claim-an-item', seconds: 79 },
      { step: 'write-the-code', seconds: 1500 },
    ]);
    const total = (lines: typeof early): number =>
      lines.steps.reduce((sum, span) => sum + span.seconds, 0);
    expect(total(early)).toBe((NOW - Date.parse('2026-12-18T10:01:12Z')) / 1000);
    expect(total(late)).toBe((NOW - Date.parse('2026-12-18T10:03:41Z')) / 1000);
  });

  it('[ADRR-05] a first step time with milliseconds prints in whole seconds, and a first step time that is not a time falls back to the stamp of the run id (valid, exceptional)', () => {
    const claimedOf = (at: string) =>
      runRecordLines({
        run: sampleRun({ runId: RUN, timing: freshTiming('claim-an-item', at) }),
        stage: 'green',
        harness: 'claude',
        failureClass: 'none',
        now: NOW,
      }).record.claimed;
    expect(claimedOf('2026-12-18T10:02:03.456Z')).toBe('2026-12-18T10:02:03Z');
    expect(claimedOf('not a time')).toBe('2026-12-18T10:00:00Z');
  });
});
