import { describe, expect, it } from '@rstest/core';
import {
  SAMPLE_ISSUE,
  SAMPLE_RUN,
  SAMPLE_SLOT,
  fakeLog,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeLog } from '@better-effect/zf-testkit';
import type { DirectorState } from '@better-effect/zf-model';
import type { Log, LogEvent } from '@better-effect/zf-ports';
import { runLog } from '../src/run-log.ts';

const RUN = sampleRun();
const OWN = Object.freeze({ runId: SAMPLE_RUN, issue: SAMPLE_ISSUE, state: RUN.state });

function rig(): {
  readonly base: FakeLog;
  readonly log: Log;
  readonly free: () => void;
} {
  const base = fakeLog();
  const busy = sampleState({ slots: [sampleSlot({ slot: SAMPLE_SLOT, run: RUN })] });
  let state: DirectorState = busy;
  const log = runLog(base, { get: () => state });
  return {
    base,
    log,
    free: () => {
      state = { ...busy, slots: busy.slots.map((slot) => ({ ...slot, run: null })) };
    },
  };
}

function named(base: FakeLog, name: string): unknown {
  return base.events.find((event) => event.event === name);
}

describe('run log: unit tests generated from this BDD description: Given the state of the slots, When an event of a slot is logged, Then it carries the run id, the issue and the state of the run of that slot, the first event of a run is preceded by one run-started event with the harness and the model, an event that names an ended run keeps the facts of that run, and an event of a free slot, of another item or of no slot is not changed', () => {
  it('[RLG-01] an event of a busy slot gets the facts of its run, and the run is told once with its model (valid)', () => {
    const { base, log } = rig();
    log.event({ slot: SAMPLE_SLOT, event: 'session-ended', detail: { how: 'x' } });
    log.event({ slot: SAMPLE_SLOT, event: 'effect-normalized' });
    expect(base.events.map((event) => event.event)).toStrictEqual([
      'run-started',
      'session-ended',
      'effect-normalized',
    ]);
    for (const event of base.events) expect(event).toMatchObject(OWN);
    const { harness, model } = sampleSlot();
    expect(base.events[0]?.detail).toStrictEqual({ harness, model });
  });

  it('[RLG-02] [regression] an event that names a run which left its slot keeps the issue and the state of that run (valid)', () => {
    const { base, log, free } = rig();
    log.event({ slot: SAMPLE_SLOT, event: 'board-read' });
    free();
    log.event({ slot: SAMPLE_SLOT, runId: SAMPLE_RUN, event: 'trace-posted' });
    expect(named(base, 'trace-posted')).toMatchObject(OWN);
  });

  it('[RLG-03] [regression] an event of a free slot, of no slot, or of another item than the item of the run is not changed (invalid)', () => {
    const { base, log, free } = rig();
    const other: LogEvent = {
      slot: SAMPLE_SLOT,
      event: 'line-skipped',
      detail: { issue: SAMPLE_ISSUE + 1 },
    };
    log.event(other);
    log.event({ event: 'board-read' });
    free();
    log.event({ slot: SAMPLE_SLOT, event: 'session-warm-ready' });
    expect(base.events).toStrictEqual([
      other,
      { event: 'board-read' },
      { slot: SAMPLE_SLOT, event: 'session-warm-ready' },
    ]);
  });

  it('[RLG-04] an event that names a run nobody knows takes the issue and the state from its own detail (exceptional)', () => {
    const { base, log } = rig();
    const detail = { issue: 9, state: 'plan', stage: 1 };
    log.event({ runId: 'o/m/w9@20261224T213524Z', event: 'leftover-kept', detail });
    expect(base.events).toStrictEqual([
      { runId: 'o/m/w9@20261224T213524Z', issue: 9, state: 'plan', event: 'leftover-kept', detail },
    ]);
  });

  it('[RLG-05] the lines for a person pass through (valid)', () => {
    const { base, log } = rig();
    log.say('a');
    log.warn('b');
    expect([base.said, base.warnings]).toStrictEqual([['a'], ['b']]);
  });
});
