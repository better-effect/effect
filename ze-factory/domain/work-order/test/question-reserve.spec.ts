import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { TrackerError } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { fakeGit, fakeTracker, SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { reservedNumbersOf } from '../src/question-reserve.ts';

const QUEUE = 730;
const MAIN_SHA = 'a'.repeat(40);

interface Desk {
  readonly shown: { newest: number };
  readonly fake: ReturnType<typeof fakeTracker>;
  readonly runner: (git?: ReturnType<typeof fakeGit>) => () => Promise<number | undefined>;
}

function deskOf(newest: number, refs: readonly string[] = []): Desk {
  const shown = { newest };
  const fake = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [], refs },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const tracker = {
    ...fake,
    newestQuestion: (queue: number) =>
      op<{ errors: TrackerError }>('desk-newest')(async (ctx) => {
        await ctx.use(fake.newestQuestion(queue));
        return shown.newest;
      }),
  };
  return {
    shown,
    fake,
    runner: (git = fakeGit({ remote: { main: MAIN_SHA } })) => {
      const numbers = reservedNumbersOf({ tracker, git, queue: QUEUE, waitMs: 0 });
      return async () => valueOf(await run(numbers.take()));
    },
  };
}

function creates(desk: Desk): number {
  return desk.fake.calls.filter((call) => call.method === 'createRef').length;
}

describe('the reserved number of a question', () => {
  it('[ADNQ-24] a free number is reserved at the head of main between two reads (valid)', async () => {
    const desk = deskOf(7);
    expect(await desk.runner()()).toBe(8);
    expect(desk.fake.calls).toStrictEqual([
      { method: 'newestQuestion', args: [QUEUE] },
      { method: 'questionRefs', args: [] },
      { method: 'createRef', args: ['question/8', MAIN_SHA, 1] },
      { method: 'newestQuestion', args: [QUEUE] },
      { method: 'questionRefs', args: [] },
    ]);
    expect(desk.fake.refs()).toStrictEqual(['question/8']);
  });

  it('[ADNQ-25] a number that is posted with no ref after the read is not taken (valid)', async () => {
    const desk = deskOf(7);
    desk.fake.before('createRef', () => {
      desk.shown.newest = 8;
    });
    expect(await desk.runner()()).toBe(9);
  });

  it('[ADNQ-26] four runners at once take four numbers (valid)', async () => {
    const desk = deskOf(7);
    const runners = Array.from({ length: 4 }, () => desk.runner());
    const taken = await Promise.all(runners.map(async (take) => take()));
    expect(new Set(taken)).toStrictEqual(new Set([8, 9, 10, 11]));
  });

  it('[ADNQ-27] a ref ten below goes and a ref nine below stays, and the next number is above the highest ref when the tracker shows an old maximum (valid)', async () => {
    const desk = deskOf(10);
    expect(await desk.runner()()).toBe(11);
    desk.shown.newest = 20;
    expect(await desk.runner()()).toBe(21);
    expect(desk.fake.refs()).toStrictEqual(['question/21']);
    desk.shown.newest = 10;
    expect(await desk.runner()()).toBe(22);
    desk.shown.newest = 29;
    expect(await desk.runner()()).toBe(30);
    expect(desk.fake.refs()).toStrictEqual(['question/21', 'question/22', 'question/30']);
  });

  it('[ADNQ-28] twenty refs of stopped runs are passed in one try (valid)', async () => {
    const refs = Array.from({ length: 20 }, (_, index) => `question/${String(index + 9)}`);
    const desk = deskOf(8, refs);
    expect(await desk.runner()()).toBe(29);
    expect(creates(desk)).toBe(1);
  });

  it('[ADNQ-29] a number is given up when a ref ten higher shows up after the first read, and kept when the ref is nine higher (valid, exceptional)', async () => {
    for (const { late, taken } of [
      { late: 'question/17', taken: 8 },
      { late: 'question/18', taken: 19 },
    ]) {
      const desk = deskOf(7);
      desk.fake.before('createRef', async () => {
        await run(desk.fake.createRef(late, 'b'));
      });
      expect(await desk.runner()()).toBe(taken);
    }
  });

  it('[ADNQ-30] a failed list, create, second read or head of main gives no number, and the next try gives one (exceptional)', async () => {
    for (const { method, tried } of [
      { method: 'questionRefs', tried: 0 },
      { method: 'createRef', tried: 1 },
    ] as const) {
      const desk = deskOf(7);
      desk.fake.failNext(method, 'outage');
      expect(await desk.runner()()).toBeUndefined();
      expect(creates(desk)).toBe(tried);
      expect(await desk.runner()()).toBe(8);
    }
    for (const method of ['newestQuestion', 'questionRefs'] as const) {
      const desk = deskOf(7);
      desk.fake.before('createRef', () => {
        desk.fake.failNext(method, 'outage');
      });
      expect(await desk.runner()()).toBeUndefined();
      expect(await desk.runner()()).toBe(9);
    }
    const headless = deskOf(7);
    expect(await headless.runner(fakeGit())()).toBeUndefined();
    const git = fakeGit({ remote: { main: MAIN_SHA } });
    git.failNext('remoteHead', 'fatal: unable to access');
    const take = headless.runner(git);
    expect(await take()).toBeUndefined();
    expect(creates(headless)).toBe(0);
    expect(await take()).toBe(8);
  });

  it('[ADNQ-31] a ref whose name is no number, or a number above the safe integers, is not counted (invalid)', async () => {
    const desk = deskOf(7, ['question/x', 'question/40x', 'question/99999999999999999999']);
    expect(await desk.runner()()).toBe(8);
  });

  it('[ADNQ-32] the lowest five old refs are deleted, and a failed delete loses no number (exceptional)', async () => {
    const refs = [12, 9, 7, 6, 5, 4, 3].map((n) => `question/${String(n)}`);
    const desk = deskOf(30, refs);
    desk.fake.failNext('deleteRef', 'outage');
    expect(await desk.runner()()).toBe(31);
    expect(desk.fake.refs()).toStrictEqual([
      'question/12',
      'question/9',
      'question/3',
      'question/31',
    ]);
  });

  it('[ADNQ-33] after twenty creates the try ends with no number, and the next try goes on above them (exceptional)', async () => {
    const desk = deskOf(7);
    for (let n = 0; n < 20; n += 1) {
      desk.fake.before('createRef', () => {
        desk.shown.newest += 1;
      });
    }
    expect(await desk.runner()()).toBeUndefined();
    expect(creates(desk)).toBe(20);
    expect(await desk.runner()()).toBe(28);
  });

  it('[ADNQ-4101-1] a read of the newest number that is slower than the wait gives no number and reserves nothing (exceptional)', async () => {
    const desk = deskOf(7);
    const tracker = {
      ...desk.fake,
      newestQuestion: () =>
        op('slow-scan')(async (ctx) => {
          await ctx.sleep(60_000);
          return 7;
        }),
    };
    const git = fakeGit({ remote: { main: MAIN_SHA } });
    const numbers = reservedNumbersOf({ tracker, git, queue: QUEUE, waitMs: 3000 });
    const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
    const done = run(numbers.take(), {}, { clock });
    for (let turn = 0; turn < 1000 && clock.pending().length < 2; turn += 1) {
      await Promise.resolve();
    }
    await clock.advance(3000);
    expect(valueOf(await done)).toBeUndefined();
    expect(creates(desk)).toBe(0);
  });
});
