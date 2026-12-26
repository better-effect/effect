import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { makeLog } from '../src/log.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);

interface Harness {
  readonly appended: string[];
  readonly out: string[];
  readonly errors: string[];
  readonly log: ReturnType<typeof makeLog>;
}

function harness(failOn?: string, quiet?: () => boolean): Harness {
  const appended: string[] = [];
  const out: string[] = [];
  const errors: string[] = [];
  const append = (line: string): Op<void, StateError> => {
    return async () => {
      await Promise.resolve();
      if (line === failOn) {
        return err(new StateError({ message: 'disk full', file: 'events.jsonl', problems: [] }));
      }
      appended.push(line);
      return ok(undefined);
    };
  };
  const clock = fakeClock({ now: START });
  const log = makeLog({
    append,
    clock,
    out: (line) => out.push(line),
    err: (line) => errors.push(line),
    ...(quiet === undefined ? {} : { quiet }),
  });
  return { appended, out, errors, log };
}

describe('log: unit tests generated from this BDD description: Given a log on a fake clock, When lines and events are written, Then each event is one JSON line with the time of the clock, in order, and no secret is printed', () => {
  it('[ADL-01] [regression] an event is one JSON line with the time of the clock and fixed key order', async () => {
    const { appended, log } = harness();
    log.event({ slot: 'mbp-worker-1', runId: 'r1', event: 'run-started', detail: { issue: 7 } });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(appended).toStrictEqual([
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"slot":"mbp-worker-1","runId":"r1","event":"run-started","detail":{"issue":7}}',
    ]);
  });

  it('[ADL-02] say and line give the prefixes, and warn goes to the error stream', () => {
    const { out, errors, log } = harness();
    log.say('the core is ready');
    log.line('mbp-worker-1', 'claimed #7');
    log.warn('contribute: a warning');
    expect(out).toStrictEqual(['contribute: the core is ready', 'mbp-worker-1  claimed #7']);
    expect(errors).toStrictEqual(['contribute: a warning']);
  });

  it('[ADL-03] [regression] a detail key that ends in TOKEN, KEY or SECRET is masked', async () => {
    const { appended, log } = harness();
    log.event({
      event: 'start-timing',
      detail: { GH_TOKEN: 'abc', API_KEY: 'k', clientSecret: 's', slot: 'visible' },
    });
    expect((await log.flush()({})).kind).toBe('ok');
    const line = appended[0] ?? '';
    expect(line).not.toContain('abc');
    expect(line).toContain('"GH_TOKEN":"***"');
    expect(line).toContain('"API_KEY":"***"');
    expect(line).toContain('"clientSecret":"***"');
    expect(line).toContain('"slot":"visible"');
  });

  it('[ADL-04] [regression] a failed append is one error line and never a failure of the caller', async () => {
    const first = '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"pass-started"}';
    const { errors, log } = harness(first);
    log.event({ event: 'pass-started' });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(errors).toStrictEqual(['contribute: the event log was not written: disk full']);
  });

  it('[ADL-05] [regression] two events keep their order after a flush', async () => {
    const { appended, log } = harness();
    log.event({ event: 'pass-started' });
    log.event({ event: 'pass-ended' });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(appended).toStrictEqual([
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"pass-started"}',
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"pass-ended"}',
    ]);
  });

  it('[ADL-06] a quiet log writes say, line and warn as console events and prints nothing (valid)', async () => {
    const { appended, out, errors, log } = harness(undefined, () => true);
    log.say('the core is ready');
    log.line('mbp-worker-1', 'claimed #7');
    log.warn('contribute: a warning');
    expect((await log.flush()({})).kind).toBe('ok');
    expect(out).toStrictEqual([]);
    expect(errors).toStrictEqual([]);
    expect(appended.map((line): unknown => JSON.parse(line))).toStrictEqual([
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'out', text: 'contribute: the core is ready' },
      },
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'out', text: 'mbp-worker-1  claimed #7' },
      },
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'err', text: 'contribute: a warning' },
      },
    ]);
  });

  it('[ADL-07] a log that turns quiet in the middle keeps the order of its lines: the lines before go to the console, the lines after to the event log (exceptional)', async () => {
    let quiet = false;
    const { appended, out, log } = harness(undefined, () => quiet);
    log.say('first');
    quiet = true;
    log.say('second');
    expect((await log.flush()({})).kind).toBe('ok');
    expect(out).toStrictEqual(['contribute: first']);
    expect(appended).toHaveLength(1);
    expect(appended[0]).toContain('contribute: second');
  });
});
