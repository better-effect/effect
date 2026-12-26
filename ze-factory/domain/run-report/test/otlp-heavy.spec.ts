import { describe, expect, it } from '@rstest/core';
import { named, clocksOf, jobEvents, spansOf } from './support/spans.ts';
import { at } from './support/activity.ts';

describe('a heavy job as spans: unit tests generated from this BDD description: Given the events of a job of the heavy queue, When the spans are made, Then a job gives one span for its wait and one for its work with the lane, the group and the jobs ahead, a failed job is an error, a dropped job has a wait only, a job with no end is left out, and the command never gets into a span', () => {
  it('[OTH-01] a job of no run is a trace of its own with a wait and a work span (valid)', () => {
    const { spans, traces } = spansOf(
      jobEvents({
        job: 'j1',
        slot: 'pool',
        queued: '10:01:00',
        started: '10:03:00',
        ended: '10:04:00',
      }),
    );
    expect(traces).toBe(1);
    const [root] = named(spans, 'heavy request');
    const [wait] = named(spans, 'heavy-wait-turn');
    const [exec] = named(spans, 'exec pnpm nx');
    expect(clocksOf(root)).toStrictEqual(['10:01:00', '10:04:00']);
    expect(clocksOf(wait)).toStrictEqual(['10:01:00', '10:03:00']);
    expect(clocksOf(exec)).toStrictEqual(['10:03:00', '10:04:00']);
    expect([wait?.parentID, exec?.parentID]).toStrictEqual([root?.spanID, root?.spanID]);
    expect(wait?.attributes).toStrictEqual({
      slot: 'pool',
      kind: 'request',
      group: 'short',
      program: 'pnpm nx',
      lane: 2,
      ahead: 3,
      status: 'ok',
    });
  });

  it('[OTH-02] a failed job is an error, and its work too, but not its wait (invalid)', () => {
    const { spans } = spansOf(
      jobEvents({
        job: 'j1',
        queued: '10:01:00',
        started: '10:03:00',
        ended: '10:04:00',
        kind: 'gate',
        label: 'gate-1-clean-room.log',
        result: 'failed',
      }),
    );
    expect(spans.map(({ name, failed }) => [name, failed])).toStrictEqual([
      ['heavy gate', true],
      ['heavy-wait-turn', false],
      ['exec gate', true],
    ]);
    expect(spans[0]?.attributes['gate']).toBe('clean-room');
  });

  it('[OTH-03] a job with no end is left out, and a dropped job has its wait only (exceptional)', () => {
    const open = jobEvents({ job: 'j1', queued: '10:01:00', started: '10:03:00' });
    expect(spansOf(open).spans).toStrictEqual([]);
    const queued = open.slice(0, 1);
    const detail = { job: 'j1', label: 'pnpm nx run core:test', waitMs: 60_000 };
    const dropped = { at: at('10:02:00'), event: 'heavy-dropped', slot: 'w1', detail };
    const { spans } = spansOf([...queued, dropped]);
    expect(spans.map(({ name }) => name)).toStrictEqual(['heavy request', 'heavy-wait-turn']);
    expect(spans[0]?.attributes['status']).toBe('dropped');
  });

  it('[OTH-04] an old job with no id gets the same span ids each time (exceptional)', () => {
    const old = [
      {
        at: at('10:05:00'),
        event: 'heavy-ended',
        slot: 'w1',
        detail: { waitMs: 60_000, runMs: 60_000, result: 'ok', kind: 'prepare' },
      },
    ];
    const first = spansOf(old).spans;
    expect(first.map(({ name }) => name)).toStrictEqual([
      'heavy prepare',
      'heavy-wait-turn',
      'exec other',
    ]);
    expect(spansOf(old).spans).toStrictEqual(first);
  });
});
