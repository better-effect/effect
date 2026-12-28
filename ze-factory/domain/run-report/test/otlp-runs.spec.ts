import { describe, expect, it } from '@rstest/core';
import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import type { EventSeed } from './support/events.ts';
import { RUN, at, ended, opTimes } from './support/activity.ts';
import { clocksOf, jobEvents, named, spansOf } from './support/spans.ts';

const MIN = 60_000;
const IDS = runTraceOf(RUN);
const STARTED: EventSeed = Object.freeze({
  at: at('10:00:10'),
  event: 'run-started',
  slot: 'w1',
  runId: RUN,
  detail: Object.freeze({ harness: 'claude', model: 'm-1' }),
});
const PREPARED = opTimes('10:05:00', 4 * MIN, { order: 3 * MIN, send: MIN });
const FINISHED = opTimes('10:25:00', 10 * MIN, {
  'finish:gates': 8 * MIN,
  'finish:effects': 2 * MIN,
  finish: 10 * MIN,
});

function runEvent(
  clock: string,
  event: string,
  detail: Readonly<Record<string, unknown>>,
): EventSeed {
  return { at: at(clock), event, slot: 'w1', runId: RUN, detail };
}

const WHOLE: readonly EventSeed[] = Object.freeze([
  STARTED,
  PREPARED,
  ...jobEvents({
    job: 'j1',
    runID: RUN,
    queued: '10:06:00',
    started: '10:07:00',
    ended: '10:08:00',
  }),
  ...jobEvents({
    job: 'j2',
    runID: RUN,
    queued: '10:16:00',
    started: '10:19:00',
    ended: '10:20:00',
    kind: 'gate',
    label: 'gate-1-clean-room.log',
  }),
  runEvent('10:21:00', 'gate-ran', { gate: 'clean-room', result: 'ok', ms: 6 * MIN }),
  FINISHED,
  ended('10:25:00'),
  runEvent('10:25:30', 'tail-ended', { totalMs: 30_000, usageMs: 10_000, postMs: 20_000 }),
]);

describe('a run as one trace: unit tests generated from this BDD description: Given the events of a run, When the spans are made, Then the run has one root with the fixed ids, the claim, the operations, the turns of the session and the tail are under it, a job hangs under the gate or the operation that holds it, a restart changes no id, and a run with no end has no root', () => {
  it('[OTR-01] one run gives one root with the fixed ids and the facts of the run (valid)', () => {
    const { spans, open } = spansOf(WHOLE);
    const roots = spans.filter((span) => span.parentID === undefined);
    expect(open).toBe(0);
    expect(roots).toHaveLength(1);
    expect(roots[0]).toMatchObject({ traceID: IDS.traceID, spanID: IDS.rootID });
    expect(roots[0]?.name).toBe('run green');
    expect(clocksOf(roots[0])).toStrictEqual(['10:00:00', '10:25:00']);
    expect(roots[0]?.attributes).toStrictEqual({
      issue: 7,
      rounds: 1,
      'gate.rounds': 1,
      slot: 'w1',
      'run.id': RUN,
      state: 'green',
      harness: 'claude',
      model: 'm-1',
      outcome: 'handed-off',
    });
    expect(new Set(spans.map((span) => span.traceID)).size).toBe(1);
    expect(new Set(spans.map((span) => span.spanID)).size).toBe(spans.length);
  });

  it('[OTR-02] a job hangs under the smallest span that holds it, and the parts of the run are in their place (valid)', () => {
    const { spans } = spansOf(WHOLE);
    const one = (name: string): (typeof spans)[number] | undefined => named(spans, name)[0];
    expect(clocksOf(one('claim'))).toStrictEqual(['10:00:00', '10:01:00']);
    expect(clocksOf(one('prepare'))).toStrictEqual(['10:01:00', '10:05:00']);
    expect(clocksOf(one('session turn'))).toStrictEqual(['10:05:00', '10:15:00']);
    expect(clocksOf(one('gate clean-room'))).toStrictEqual(['10:15:00', '10:21:00']);
    expect(one('gate clean-room')?.parentID).toBe(one('turn')?.spanID);
    expect(one('heavy gate')?.parentID).toBe(one('gate clean-room')?.spanID);
    expect(one('heavy request')?.parentID).toBe(IDS.rootID);
    expect(clocksOf(one('tail'))).toStrictEqual(['10:25:00', '10:25:30']);
    expect(clocksOf(one('tail:post'))).toStrictEqual(['10:25:10', '10:25:30']);
    expect(one('finish:gates')?.attributes).toStrictEqual({ approx: true });
  });

  it('[OTR-03] a restart in the middle of the run gives one trace with the same ids (valid)', () => {
    const restart = { at: at('10:12:00'), event: 'supervisor-restart', detail: { restart: 1 } };
    const recovered = runEvent('10:12:30', 'run-recovered', { kind: 'continue', ms: 2000 });
    const { spans } = spansOf([...WHOLE, restart, recovered]);
    const ids = new Set(spans.map((span) => span.spanID));
    expect(new Set(spans.map((span) => span.traceID))).toStrictEqual(new Set([IDS.traceID]));
    expect(spansOf(WHOLE).spans.every((span) => ids.has(span.spanID))).toBe(true);
    expect(named(spans, 'recover')[0]).toMatchObject({ attributes: { kind: 'continue' } });
  });

  it('[OTR-04] a run with no end has its children but no root, and it counts as open (invalid)', () => {
    const { spans, open } = spansOf([STARTED, PREPARED]);
    expect(open).toBe(1);
    expect(spans.map((span) => span.name)).toStrictEqual(['claim', 'prepare', 'order', 'send']);
    expect(spans.filter((span) => span.name !== 'order' && span.name !== 'send')).toHaveLength(2);
    expect(spans[1]?.parentID).toBe(IDS.rootID);
  });

  it('[OTR-05] a failed run and a failed gate are errors with no message, and a run-ended line that came twice gives one root (invalid, exceptional)', () => {
    const cause = 'a sentence that a model wrote';
    const failed = ended('10:25:00', { outcome: 'failed', cause });
    const gate = runEvent('10:21:00', 'gate-ran', { gate: 'vocabulary', result: 'failed', ms: 5 });
    const remote = runEvent('10:22:00', 'gate-remote-ended', { gate: 'vocabulary', waitMs: 1000 });
    const { spans } = spansOf([STARTED, gate, remote, failed, failed]);
    const roots = spans.filter((span) => span.parentID === undefined);
    expect(roots).toHaveLength(1);
    expect(roots[0]).toMatchObject({ failed: true, attributes: { outcome: 'failed' } });
    expect(named(spans, 'gate vocabulary')[0]?.failed).toBe(true);
    expect(named(spans, 'gate-remote')[0]?.failed).toBe(false);
    expect(JSON.stringify(spans)).not.toContain(cause);
  });

  it('[OTR-06] a pass of a single-job slot ends with its own event (valid)', () => {
    const { spans, open } = spansOf([
      { ...runEvent('10:00:05', 'pass-started', { job: 'triage' }), state: 'job' },
      {
        ...runEvent('10:09:00', 'pass-ended', { job: 'triage', outcome: 'completed' }),
        state: 'job',
      },
    ]);
    expect(open).toBe(0);
    const [root] = named(spans, 'run job');
    expect(clocksOf(root)).toStrictEqual(['10:00:00', '10:09:00']);
    expect(root?.attributes).toMatchObject({ kind: 'triage', outcome: 'completed' });
  });

  it('[OTR-07] a wait for a result that an earlier operation already handled is left out, and a fresh one stays (valid, exceptional)', () => {
    const second = opTimes('10:15:00', MIN, { 'result-wait': 2 * MIN, finish: MIN });
    const third = opTimes('10:17:00', MIN, { 'result-wait': 5 * MIN, finish: MIN });
    const { spans } = spansOf([STARTED, PREPARED, second, third, ended('10:18:00')]);
    expect(named(spans, 'result-wait').map(clocksOf)).toStrictEqual([['10:12:00', '10:14:00']]);
    expect(named(spans, 'turn')).toHaveLength(2);
  });
});
