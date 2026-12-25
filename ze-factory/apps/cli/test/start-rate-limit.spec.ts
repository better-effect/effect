import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, run } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { ghChain } from '../src/check-core-gh.ts';
import type { GhDeps } from '../src/check-core-gh.ts';
import { limitsOf } from '../src/check-line.ts';
import type { CheckLimit } from '../src/check-line.ts';

const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 25, 6, 5, 0);

function failure(name: TrackerError['class'], retryAfterMs?: number): TrackerError {
  return new TrackerError({
    message: `gh api user: ${name}`,
    class: name,
    status: 403,
    write: false,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  });
}

function trackerOf(errors: TrackerError[]): GhDeps['tracker'] & { readonly asked: () => number } {
  let asked = 0;
  const login = (): Op<string, TrackerError> => async () => {
    asked += 1;
    const error = errors.shift();
    return Promise.resolve(error === undefined ? ok('octo') : err(error));
  };
  return { login, canWrite: () => async () => Promise.resolve(ok(true)), asked: () => asked };
}

async function levels(
  clock: FakeClock,
  tracker: GhDeps['tracker'],
  limit: CheckLimit,
  minutes: number,
): Promise<readonly string[] | string> {
  const pending = run(ghChain({ tracker }, 'o/r', limit), {}, { clock });
  for (let at = 0; at < minutes; at += 1) {
    for (let turn = 0; turn < 10; turn += 1) await clock.advance(0);
    await clock.advance(MINUTE);
  }
  const done = await pending;
  return done.kind === 'ok' ? done.value.lines.map((line) => line.level) : done.kind;
}

describe('a start while the GitHub budget is empty: unit tests generated from this BDD description: Given a gh login check that GitHub answers with a rate limit, When the runner starts, Then the check says until when it waits, waits past its own time limit to the reset and goes on, a time of 0 fails the start at once as before, a wait past the longest time fails, and a lost login still fails at once', () => {
  it('[AD-SRL-01] the start waits 40 minutes to the reset, says so once and then passes (valid)', async () => {
    const said: string[] = [];
    const clock = fakeClock({ now: NOW, sleep: 'virtual' });
    const tracker = trackerOf([failure('rate-limited', 40 * MINUTE)]);
    const limit = { ...limitsOf({}).general, say: (line: string) => void said.push(line) };
    expect(await levels(clock, tracker, limit, 45)).toStrictEqual(['OK', 'OK']);
    expect(tracker.asked()).toBe(2);
    expect(said).toStrictEqual([
      'contribute: gh login waits for the GitHub rate limit until 2026-12-25T06:45:00.000Z, then it tries again',
    ]);
  });

  it('[AD-SRL-02] a time of 0 keeps the old end: the check fails at once (invalid)', async () => {
    const clock = fakeClock({ now: NOW, sleep: 'virtual' });
    const tracker = trackerOf([failure('rate-limited', MINUTE)]);
    expect(await levels(clock, tracker, { ms: 20_000, retries: 0 }, 1)).toStrictEqual(['FAIL']);
    expect(tracker.asked()).toBe(1);
  });

  it('[AD-SRL-03] a wait that would pass the longest time fails, and a lost login never waits (exceptional)', async () => {
    const limit = { ms: 20_000, retries: 0, rateLimitMs: 10 * MINUTE };
    const clock = fakeClock({ now: NOW, sleep: 'virtual' });
    const long = trackerOf([failure('rate-limited', 40 * MINUTE)]);
    expect(await levels(clock, long, limit, 1)).toStrictEqual(['FAIL']);
    const lost = trackerOf([failure('credentials-lost')]);
    expect(await levels(clock, lost, limit, 1)).toStrictEqual(['FAIL']);
    expect(lost.asked()).toBe(1);
  });

  it('[AD-SRL-04] a rate limit with no reset time is asked again after one minute (exceptional)', async () => {
    const clock = fakeClock({ now: NOW, sleep: 'virtual' });
    const tracker = trackerOf([failure('rate-limited'), failure('rate-limited')]);
    expect(await levels(clock, tracker, limitsOf({}).general, 4)).toStrictEqual(['OK', 'OK']);
    expect(tracker.asked()).toBe(3);
  });
});
