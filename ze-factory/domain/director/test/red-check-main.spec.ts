import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { mainRedOf } from '../src/red-check-main.ts';

const TARGET = { repository: 'o/r', branch: 'main' };

async function namesOf(answer: string | TrackerError, names: readonly string[]) {
  const asked: (readonly string[])[] = [];
  const ghRead = (args: readonly string[]): Op<string, TrackerError> =>
    op<{ errors: TrackerError }>('test-read')(async (ctx) => {
      asked.push(args);
      return typeof answer === 'string' ? Promise.resolve(answer) : ctx.fail(answer);
    });
  const read = await run(mainRedOf({ ...TARGET, ghRead })(names));
  return { read, asked };
}

describe('the failed checks of main', () => {
  it('[RDCM-01] only the asked names that failed on the newest commit of main come back (valid)', async () => {
    const { read, asked } = await namesOf('Tests\nDocs\n', ['Lint', 'Tests']);
    expect(read).toStrictEqual(ok(['Tests']));
    expect(asked[0]?.[1]).toBe('repos/o/r/commits/main/check-runs?filter=latest&per_page=100');
  });

  it('[RDCM-02] no failed check on main and no asked name give an empty list (invalid)', async () => {
    expect((await namesOf('', ['Tests'])).read).toStrictEqual(ok([]));
    const none = await namesOf('Tests\n', []);
    expect(none.read).toStrictEqual(ok([]));
    expect(none.asked).toStrictEqual([]);
  });

  it('[RDCM-03] a read that fails and a tracker with no such read say nothing about main (exceptional)', async () => {
    const error = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });
    expect((await namesOf(error, ['Tests'])).read).toStrictEqual(ok([]));
    const unread = await run(mainRedOf({ ...TARGET, ghRead: undefined })(['Tests']));
    expect(unread).toStrictEqual(ok([]));
  });
});
