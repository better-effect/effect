import { describe, expect, it } from '@rstest/core';
import type { EventSeed } from './support/events.ts';
import { at } from './support/activity.ts';
import { clocksOf, named, spansOf } from './support/spans.ts';

const RESTART: EventSeed = Object.freeze({
  at: at('10:00:00'),
  event: 'supervisor-restart',
  detail: Object.freeze({ restart: 3, code: 76 }),
});

function mark(clock: string, step: string, seconds: number): EventSeed {
  const detail = { step, ms: seconds * 1000, ...(step === 'first-claim' ? { issue: 7 } : {}) };
  return { at: at(clock), event: 'start-timing', detail };
}

const START: readonly EventSeed[] = Object.freeze([
  RESTART,
  mark('10:00:11', 'claims-held', 1),
  mark('10:00:13', 'slots-open', 3),
  mark('10:00:20', 'held-items', 10),
  mark('10:00:22', 'runs-recovered', 12),
  mark('10:03:22', 'first-claim', 192),
]);

describe('the starts and the passes of the director: unit tests generated from this BDD description: Given the start marks and the pass events of the log, When the spans are made, Then a start is one trace from the restart to the first claim, the steps that run at the same time start together and the later ones follow them, a start with no claim has no root, and a pass is a trace of its own', () => {
  it('[OTD-01] a start shows the boot, the steps at once, the recovery and the walk to the first claim (valid)', () => {
    const { spans, open } = spansOf(START);
    expect(open).toBe(0);
    expect(spans.map((span) => [span.name, ...clocksOf(span)])).toStrictEqual([
      ['director start', '10:00:00', '10:03:22'],
      ['boot', '10:00:00', '10:00:10'],
      ['claims-held', '10:00:10', '10:00:11'],
      ['slots-open', '10:00:10', '10:00:13'],
      ['held-items', '10:00:10', '10:00:20'],
      ['recover', '10:00:20', '10:00:22'],
      ['walk', '10:00:22', '10:03:22'],
    ]);
    expect(spans[0]?.attributes).toStrictEqual({ restart: 3 });
    expect(named(spans, 'walk')[0]?.attributes).toStrictEqual({ issue: 7, approx: true });
  });

  it('[OTD-02] a claim before the end of the recovery starts its walk with the steps (valid)', () => {
    const early = [...START.slice(0, 4), mark('10:00:21', 'first-claim', 11), START[4] ?? RESTART];
    expect(clocksOf(named(spansOf(early).spans, 'walk')[0])).toStrictEqual([
      '10:00:10',
      '10:00:21',
    ]);
  });

  it('[OTD-03] a start with no claim has no root and counts as open, and a start with no mark gives nothing (invalid)', () => {
    const { spans, open } = spansOf(START.slice(0, 5));
    expect(open).toBe(1);
    expect(spans.every((span) => span.parentID !== undefined)).toBe(true);
    expect(spansOf([RESTART]).spans).toStrictEqual([]);
  });

  it('[OTD-04] an unknown step is not drawn, and the marks of a later start stay with it (exceptional)', () => {
    const later = { ...RESTART, at: at('10:10:00') };
    const { spans, traces } = spansOf([
      ...START,
      mark('10:04:00', 'a sentence', 230),
      later,
      mark('10:10:05', 'slots-open', 4),
    ]);
    expect(traces).toBe(2);
    expect(named(spans, 'a sentence')).toStrictEqual([]);
    expect(named(spans, 'slots-open').map((span) => clocksOf(span)[1])).toStrictEqual([
      '10:00:13',
      '10:10:05',
    ]);
  });

  it('[OTD-05] a housekeeping pass has its steps, and a pass with no time gives nothing (valid, invalid)', () => {
    const steps = { disk: 1000, runFolders: 4000 };
    const pass = { at: at('10:05:05'), event: 'housekeeping', detail: { ms: 5000, steps } };
    const { spans } = spansOf([pass, { at: at('10:06:00'), event: 'pool-made', detail: {} }]);
    expect(spans.map((span) => [span.name, ...clocksOf(span)])).toStrictEqual([
      ['housekeeping', '10:05:00', '10:05:05'],
      ['housekeeping:disk', '10:05:00', '10:05:01'],
      ['housekeeping:run-folders', '10:05:01', '10:05:05'],
    ]);
  });

  it('[OTD-06] marks with a start of their own are exact, and the calls of the start hang in its trace (valid)', () => {
    const from = (clock: string): number => Date.parse(at(clock));
    const exact = (clock: string, step: string, began: string): EventSeed => ({
      at: at(clock),
      event: 'start-timing',
      detail: { step, ms: from(clock) - from('10:00:10'), from: from(began) },
    });
    const calls = {
      at: at('10:01:00'),
      event: 'call-times',
      detail: {
        from: from('10:00:20'),
        calls: [
          ['gh.issues.list', 0, 5000],
          ['git.fetch', 1000, 19],
          ['a sentence', 0, 900],
          ['git.push', 0],
        ],
        dropped: 0,
      },
    };
    const { spans } = spansOf([
      RESTART,
      exact('10:00:30', 'board-read', '10:00:20'),
      exact('10:00:40', 'first-claim', '10:00:15'),
      calls,
    ]);
    expect(spans.map((span) => [span.name, ...clocksOf(span)])).toStrictEqual([
      ['director start', '10:00:00', '10:00:40'],
      ['boot', '10:00:00', '10:00:10'],
      ['board-read', '10:00:20', '10:00:30'],
      ['walk', '10:00:15', '10:00:40'],
      ['gh.issues.list', '10:00:20', '10:00:25'],
    ]);
    expect(spans.some((span) => span.attributes['approx'] === true)).toBe(false);
  });

  it('[OTD-07] a long tick and a claim walk are traces with exact steps, and one with no start gives nothing (valid, invalid)', () => {
    const from = Date.parse(at('10:00:00'));
    const times = {
      totalMs: 4000,
      steps: { 'tick:core': 3000 },
      from,
      spans: [['tick:core', 1000, 3000]],
    };
    const tick = { at: at('10:00:04'), event: 'tick-times', detail: { ...times, tick: 9 } };
    const { spans } = spansOf([tick, { ...tick, detail: { totalMs: 4000 } }]);
    expect(spans.map((span) => [span.name, ...clocksOf(span)])).toStrictEqual([
      ['loop-tick', '10:00:00', '10:00:04'],
      ['tick:core', '10:00:01', '10:00:04'],
    ]);
    expect(spans[0]?.attributes).toStrictEqual({ tick: 9 });
  });
});
