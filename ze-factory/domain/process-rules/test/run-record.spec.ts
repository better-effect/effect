import { describe, expect, it } from '@rstest/core';
import { freshTiming } from '@better-effect/zf-model';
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

  it('[ADRR-03] a timing with no order gives round none and stage-since unknown, and a run id with no stamp gives claimed unknown (invalid)', () => {
    const lines = runRecordLines({
      run: sampleRun({
        runId: 'no stamp',
        timing: freshTiming('job-lease', '2026-12-18T10:00:00Z'),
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
});
