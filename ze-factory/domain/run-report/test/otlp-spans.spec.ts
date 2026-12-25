import { describe, expect, it } from '@rstest/core';
import { otlpRequests } from '../src/otlp-json.ts';
import type { EventSeed } from './support/events.ts';
import { RUN, at, ended, opTimes } from './support/activity.ts';
import { jobEvents, spansOf } from './support/spans.ts';

const PLANTED = 'planted-text-of-a-model';
const PASS: EventSeed = Object.freeze({
  at: at('10:30:00'),
  event: 'pool-made',
  detail: Object.freeze({ ms: 1000 }),
});

describe('the spans of a window: unit tests generated from this BDD description: Given the parsed event log and a window, When the spans are made, Then each trace that ends in the window or later is whole, older work and later events stay out, a broken line is skipped, and no free text of the log is in the output', () => {
  it('[OTW-01] a run that started before the window is whole when it ended in it (valid)', () => {
    const seeds = [opTimes('10:05:00', 60_000, { order: 60_000 }), ended('10:25:00')];
    const { spans, traces } = spansOf(seeds, ['10:20:00', '10:40:00']);
    expect(traces).toBe(1);
    expect(spans.map((span) => span.name)).toContain('prepare');
  });

  it('[OTW-02] work that ended before the window and events after it are left out (invalid)', () => {
    expect(spansOf([PASS], ['10:31:00', '10:40:00'])).toStrictEqual({
      spans: [],
      traces: 0,
      open: 0,
    });
    expect(spansOf([PASS], ['10:00:00', '10:29:00']).spans).toStrictEqual([]);
    expect(spansOf([]).spans).toStrictEqual([]);
  });

  it('[OTW-03] a broken line is skipped and the rest stays (exceptional)', () => {
    const window = ['10:00:00', '11:00:00'] as const;
    expect(spansOf([PASS], window, ['{"at":', 'broken']).spans).toHaveLength(1);
  });

  it('[OTW-04] text of a model, a command, a path and an unknown field never get into the output (exceptional)', () => {
    const planted = {
      reason: PLANTED,
      summary: PLANTED,
      text: PLANTED,
      why: PLANTED,
      path: `/x/${PLANTED}`,
      unknown: PLANTED,
    };
    const label = `node /x/${PLANTED} --flag ${PLANTED}`;
    const events = [
      ...jobEvents({
        job: PLANTED,
        runID: RUN,
        queued: '10:06:00',
        started: '10:07:00',
        ended: '10:08:00',
        label,
      }),
      {
        at: at('10:09:00'),
        event: 'gate-ran',
        slot: 'w1',
        runId: RUN,
        detail: { gate: `${PLANTED} x`, result: `${PLANTED} x`, ms: 5, ...planted },
      },
      opTimes('10:20:00', 60_000, { [`${PLANTED} x`]: 5, order: 5 }),
      { at: at('10:21:00'), event: 'console', detail: planted },
      ended('10:25:00', {
        ...planted,
        cause: PLANTED,
        state: `${PLANTED} x`,
        model: `${PLANTED} x`,
      }),
    ];
    const text = otlpRequests(spansOf(events).spans).join('\n');
    expect(text).toContain('"heavy-wait-turn"');
    expect(text).not.toContain('planted');
    expect(text).not.toContain('--flag');
  });
});
