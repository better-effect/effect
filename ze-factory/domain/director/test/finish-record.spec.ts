import { describe, expect, it } from '@rstest/core';
import { freshTiming, roundOpened } from '@better-effect/zf-model';
import type { Outcome, RunTiming } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, SAMPLE_RUN } from '@better-effect/zf-testkit';
import { traceRecordOf } from '../src/finish-record.ts';
import type { Ending } from '../src/finish-types.ts';

const NOW = Date.UTC(2026, 11, 18, 10, 30, 0);

function ending(outcome: Outcome, cause?: string, modelCause = false): Ending {
  return {
    outcome,
    releaseReason: undefined,
    cause,
    routeLine: undefined,
    made: false,
    noWrite: false,
    kept: false,
    moved: false,
    toPlan: false,
    modelCause,
    retry: undefined,
    stop: undefined,
    reason: undefined,
    extra: [],
    keepWorktree: false,
    read: [],
    offPath: [],
    summary: undefined,
  };
}

function timing(patch: Partial<RunTiming> = {}): RunTiming {
  return {
    ...freshTiming('claim-an-item', '2026-12-18T10:00:00Z'),
    stageSince: '2026-12-18T09:00:00Z',
    round: 2,
    agentMs: 1_210_400,
    gatesMs: 244_000,
    heavyWaitMs: 95_000,
    refusedGate: 'preflight',
    steps: [
      { step: 'claim-an-item', at: '2026-12-18T10:00:00Z' },
      { step: 'write-the-code', at: '2026-12-18T10:00:09Z' },
    ],
    ...patch,
  };
}

function heldOf(run: RunTiming | undefined) {
  return {
    slot: sampleSlot({ harness: 'claude' }),
    run: sampleRun({
      runId: SAMPLE_RUN,
      issue: 3611,
      state: 'green',
      ...(run === undefined ? {} : { timing: run }),
    }),
  };
}

describe('finish record: unit tests generated from this BDD description: Given a run that ends with or without a timing in its record, When the runner builds the record of the trace, Then every field comes from the run record and the clock of the runner, an old record without a timing gives unknown, an open round counts to the end, a step that began after the end counts zero, and the class comes from the outcome and the cause', () => {
  it('[FIN-84] builds the record and the steps from the timing of the run (valid)', () => {
    const lines = traceRecordOf(heldOf(timing()), ending('handed-off'), NOW);
    expect(lines.record).toStrictEqual({
      issue: 3611,
      stage: 'green',
      round: 2,
      harness: 'claude',
      stageSince: '2026-12-18T09:00:00Z',
      claimed: '2026-12-18T10:00:00Z',
      ended: '2026-12-18T10:30:00Z',
      agentS: 1210,
      gatesS: 244,
      heavyWaitS: 95,
      failureClass: 'none',
      gate: 'preflight',
    });
    expect(lines.steps).toStrictEqual([
      { step: 'claim-an-item', seconds: 9 },
      { step: 'write-the-code', seconds: 1791 },
    ]);
  });

  it('[FIN-85] a run record without a timing gives unknown for each measured time and an empty step list (exceptional)', () => {
    const lines = traceRecordOf(heldOf(undefined), ending('completed'), NOW);
    expect(lines.record).toStrictEqual({
      issue: 3611,
      stage: 'green',
      round: 'unknown',
      harness: 'claude',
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

  it('[FIN-86] a round that is still open counts up to the end and a run with no order has round none and stage-since unknown (valid)', () => {
    const open = roundOpened(
      timing({ agentMs: 0, round: null, stageSince: null, refusedGate: null }),
      '2026-12-18T10:20:00Z',
    );
    const lines = traceRecordOf(heldOf(open), ending('failed', 'result-invalid'), NOW);
    expect(lines.record).toMatchObject({
      round: 'none',
      stageSince: 'unknown',
      agentS: 600,
      gate: 'none',
      failureClass: 'model-result-invalid',
    });
  });

  it('[FIN-87] a step that began after the end counts zero seconds and a bad run stamp still gives the time of the first step as claimed (exceptional)', () => {
    const late = timing({
      steps: [
        { step: 'claim-an-item', at: '2026-12-18T10:00:00Z' },
        { step: 'write-the-code', at: '2026-12-18T11:00:00Z' },
      ],
    });
    const lines = traceRecordOf(
      { slot: sampleSlot(), run: sampleRun({ runId: 'no stamp', timing: late }) },
      ending('completed'),
      NOW,
    );
    expect(lines.steps).toStrictEqual([
      { step: 'claim-an-item', seconds: 3600 },
      { step: 'write-the-code', seconds: 0 },
    ]);
    expect(lines.record.claimed).toBe('2026-12-18T10:00:00Z');
  });

  it('[FIN-88] the class follows the outcome and the cause: a refused gate, a runner fault, a stop by a person and an unknown cause that is unrecognized (invalid)', () => {
    const classOf = (outcome: Outcome, cause?: string): string =>
      traceRecordOf(heldOf(timing()), ending(outcome, cause), NOW).record.failureClass;
    expect(classOf('failed', 'gate-failed: preflight')).toBe('gate-refused');
    expect(classOf('failed', 'stand-on-main')).toBe('runner-fault');
    expect(classOf('stopped', 'stopped-by-a-person')).toBe('stopped-by-person');
    expect(classOf('failed', 'something new')).toBe('unrecognized');
    expect(classOf('needs-input')).toBe('unrecognized');
  });

  it('[FIN-89] a cause that the model wrote in its result is model-reported, and the same text from the runner is unrecognized (valid)', () => {
    const classOf = (outcome: Outcome, cause: string, modelCause: boolean): string =>
      traceRecordOf(heldOf(timing()), ending(outcome, cause, modelCause), NOW).record.failureClass;
    expect(classOf('failed', 'the hook gave no detail', true)).toBe('model-reported');
    expect(classOf('blocked', 'the hook gave no detail', true)).toBe('model-reported');
    expect(classOf('failed', 'the hook gave no detail', false)).toBe('unrecognized');
    expect(classOf('failed', 'gate-failed: preflight', false)).toBe('gate-refused');
  });
});
