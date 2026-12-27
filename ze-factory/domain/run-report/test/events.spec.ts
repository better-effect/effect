import { describe, expect, it } from '@rstest/core';
import { parseEvents } from '../src/events.ts';
import { claimedAtOf, runEndsOf } from '../src/runs.ts';
import { counted, groupBy, maxOf, medianOf, percentileOf, sumOf } from '../src/stats.ts';

const ENDED =
  '{"at":"2026-12-20T10:00:00.000Z","slot":"w1","runId":"o/m/w1@20261220T090000Z","event":"run-ended","detail":{"outcome":"handed-off","cause":null,"at":"2026-12-20T10:00:00.000Z"}}';

describe('run report events: unit tests generated from this BDD description: Given the text of an event log with good lines, blank lines and broken lines, When the report reads it, Then each good line becomes an event, a blank line is skipped, a broken line or a line with no time or no name is counted as unreadable and never stops the read, a run end is read with its outcome, its cause and, when the event has them, its state, harness, model and tokens, a stop is told from a failure, the time in a run id is read as UTC, and the statistics of a list are the median, the nearest rank percentile, the maximum and the sum', () => {
  it('[ADRR-01] a good line is an event with its time, slot, run and detail (valid)', () => {
    const parsed = parseEvents(`${ENDED}\n`);
    expect(parsed.unreadable).toBe(0);
    expect(parsed.events).toStrictEqual([
      {
        at: Date.parse('2026-12-20T10:00:00.000Z'),
        slot: 'w1',
        runID: 'o/m/w1@20261220T090000Z',
        event: 'run-ended',
        detail: { outcome: 'handed-off', cause: null, at: '2026-12-20T10:00:00.000Z' },
      },
    ]);
  });

  it('[ADRR-02] broken lines are counted and the good lines around them are kept (invalid)', () => {
    const text = [
      ENDED,
      '',
      '{"at":"2026-12-20T10:00:00.000Z"',
      '{"event":"x"}',
      '{"at":"not a time","event":"x"}',
      '[1,2]',
      ENDED,
    ].join('\n');
    const parsed = parseEvents(text);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.unreadable).toBe(4);
  });

  it('[ADRR-03] a missing text is no events and nothing unreadable (exceptional)', () => {
    expect(parseEvents(undefined)).toStrictEqual({ events: [], unreadable: 0 });
    expect(parseEvents('')).toStrictEqual({ events: [], unreadable: 0 });
  });

  it('[ADRR-04] a run end carries the outcome, the cause and the new fields, and an old end has none of them (valid)', () => {
    const newer = ENDED.replace('090000Z', '091000Z').replace(
      '"cause":null',
      '"cause":"effect-refused","state":"red","harness":"grok","model":"grok-4.7","tokens":1200',
    );
    const ends = runEndsOf(parseEvents(`${ENDED}\n${newer}`).events);
    expect(ends[0]).toMatchObject({
      outcome: 'handed-off',
      cause: undefined,
      state: undefined,
      tokens: undefined,
    });
    expect(ends[1]).toMatchObject({
      outcome: 'handed-off',
      cause: 'effect-refused',
      state: 'red',
      harness: 'grok',
      model: 'grok-4.7',
      tokens: 1200,
      slot: 'w1',
    });
  });

  it('[ADRR-05] a stop is told from a failure by the reason or the cause, and an unknown outcome is other (valid)', () => {
    const line = (detail: string, minute: number): string =>
      ENDED.replace('090000Z', `09${String(minute).padStart(2, '0')}00Z`).replace(
        /"detail":\{.*\}\}$/u,
        `"detail":{${detail}}}`,
      );
    const text = [
      line('"outcome":"failed","cause":"stopped-by-a-person"', 10),
      line('"outcome":"failed","cause":"x","reason":"stopped"', 11),
      line('"outcome":"ownership-lost","cause":null', 12),
      line('"outcome":"blocked","cause":"y"', 13),
    ].join('\n');
    expect(runEndsOf(parseEvents(text).events).map((end) => end.outcome)).toStrictEqual([
      'stopped',
      'stopped',
      'other',
      'blocked',
    ]);
  });

  it('[ADRR-06] the time in a run id is read as UTC and a run id with no time has none (valid)', () => {
    expect(claimedAtOf('o/m/w1@20261220T090000Z')).toBe(Date.UTC(2026, 11, 20, 9, 0, 0));
    expect(claimedAtOf('o/m/w1')).toBeUndefined();
  });

  it('[ADRR-07] the median, the percentile, the maximum and the sum of a list, and of an empty list (valid)', () => {
    expect(medianOf([5, 1, 3])).toBe(3);
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    expect(percentileOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(maxOf([2, 9, 4])).toBe(9);
    expect(sumOf([1, 2, 3])).toBe(6);
    expect(medianOf([])).toBeUndefined();
    expect(percentileOf([], 90)).toBeUndefined();
    expect(maxOf([])).toBeUndefined();
    expect(sumOf([])).toBe(0);
  });

  it('[ADRR-08] counted keys come most frequent first and ties by name, and groupBy keeps the order of the items (valid)', () => {
    expect(counted(['b', 'a', 'b', 'c', 'a', 'b'])).toStrictEqual([
      ['b', 3],
      ['a', 2],
      ['c', 1],
    ]);
    expect([
      ...groupBy([1, 2, 3, 4], (item) => (item % 2 === 0 ? 'even' : 'odd')).entries(),
    ]).toStrictEqual([
      ['odd', [1, 3]],
      ['even', [2, 4]],
    ]);
  });

  it('[ADRR-40] with a window start, the lines before it are skipped by their time without being parsed, so a broken line before the window is not counted, and a broken line inside it is (valid, invalid)', () => {
    const early = '{"at":"2026-12-19T10:00:00.000Z","slot":"w1","event":"x","detail":{"broken":';
    const text = [early, ENDED, '{"at":"2026-12-20T10:00:00.000Z","detail":{"broken":', ENDED].join(
      '\n',
    );
    const from = Date.parse('2026-12-20T00:00:00.000Z');
    const windowed = parseEvents(text, from);
    expect(windowed.events).toHaveLength(2);
    expect(windowed.unreadable).toBe(1);
    expect(parseEvents(text).unreadable).toBe(2);
  });

  it('[ADRR-41] a line that does not start with the time is parsed in full whatever the window, and a line at the start of the window is kept (exceptional)', () => {
    const odd = '{"slot":"w1","at":"2026-12-10T10:00:00.000Z","event":"x","detail":{}}';
    const edge = ENDED.replace(
      '"2026-12-20T10:00:00.000Z","slot"',
      '"2026-12-20T00:00:00.000Z","slot"',
    );
    const from = Date.parse('2026-12-20T00:00:00.000Z');
    const parsed = parseEvents([odd, edge].join('\n'), from);
    expect(parsed.events.map((event) => event.event)).toStrictEqual(['unlisted', 'run-ended']);
    expect(parsed.unreadable).toBe(0);
  });

  it('[ADRR-46] a line with a name that the list does not hold is kept as unlisted with its raw name, and a composed name of the list stays (valid, exceptional)', () => {
    const unlisted = [
      'retired-name',
      'early-retired-name',
      'early-early-gate-ran',
      'recover-retired',
      'toString',
    ];
    const listed = ['early-gate-ran', 'recover-finish'];
    const text = [...unlisted, ...listed]
      .map((name) => ENDED.replace('"event":"run-ended"', `"event":"${name}"`))
      .join('\n');
    const same = {
      at: Date.parse('2026-12-20T10:00:00.000Z'),
      slot: 'w1',
      runID: 'o/m/w1@20261220T090000Z',
      detail: { outcome: 'handed-off', cause: null, at: '2026-12-20T10:00:00.000Z' },
    };
    const parsed = parseEvents(text);
    expect(parsed.unreadable).toBe(0);
    expect(parsed.events).toStrictEqual([
      ...unlisted.map((name) => ({ ...same, event: 'unlisted', unlistedName: name })),
      ...listed.map((name) => ({ ...same, event: name })),
    ]);
  });
});
