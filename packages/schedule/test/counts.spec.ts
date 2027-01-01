import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { failWith, flush, scripted, sequence, succeed } from './support/ops.ts';
import { abortable, fail } from './support/retry.ts';
import type { Fail } from './support/retry.ts';

const ENDLESS = Number.POSITIVE_INFINITY;

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].find(isCount) ?? 0;

const BAD_TIMES: readonly (readonly [string, unknown])[] = Object.freeze([
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['-Infinity', Number.NEGATIVE_INFINITY],
  ['2n', 2n],
]);

function expectRefused(times: unknown): void {
  expect(Object.is(asCount(times), times)).toBe(true);
  const subject = scripted(() => succeed(1));
  const create = (): unknown => retry(subject.op, { times: asCount(times), retryOnError: [] });
  expect(create).toThrow(RangeError);
  expect(create).toThrow(/times/u);
  expect(subject.runs()).toBe(0);
}

async function expectAccepted(times: number): Promise<void> {
  const subject = scripted(() => succeed(1));
  const outcome = await run(retry(subject.op, { times, retryOnError: [] }));
  expect(outcome).toStrictEqual({ kind: 'ok', value: 1 });
  expect(subject.runs()).toBe(1);
}

describe('[schedule] retry times bounds', () => {
  for (const [name, times] of BAD_TIMES) {
    it(`[PC-042:2] [regression] retry refuses times ${name} and runs nothing`, () => {
      expectRefused(times);
    });
  }

  it('[PC-042:3] retry refuses times above the largest safe integer', () => {
    expectRefused(Number.MAX_SAFE_INTEGER + 1);
  });

  it('[PC-042:5] [regression] retry accepts times 0', async () => {
    await expectAccepted(0);
  });

  it('[PC-042:5] [regression] retry accepts the largest safe integer as times', async () => {
    await expectAccepted(Number.MAX_SAFE_INTEGER);
  });

  it('[PC-042:11] retry accepts times Infinity @DL-463', async () => {
    await expectAccepted(ENDLESS);
  });

  it('[PC-042:12] retry with times Infinity runs until the op succeeds and waits each delay @DL-463', async () => {
    const clock = fakeClock();
    const attempts = [1, 2, 3, 4, 5];
    const subject = scripted(
      sequence<string, Fail>([...attempts.map((n) => failWith(fail(n))), succeed('done')]),
    );
    const pending = run(retry(subject.op, { times: ENDLESS, delay: 10 }), {}, { clock });
    await flush();
    for (const attempt of attempts) {
      expect(subject.runs()).toBe(attempt);
      expect(clock.pending()).toStrictEqual([attempt * 10]);
      await clock.advance(10);
    }
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(subject.runs()).toBe(6);
    expect(clock.now()).toBe(50);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[PC-042:13] retry with times Infinity stops at retryOnError, retryIf and policy @DL-463', async () => {
    const refused = scripted<never, Fail>((n) => failWith(fail(n)));
    const first = await run(retry(refused.op, { times: ENDLESS, retryOnError: () => false }));
    expect(first).toStrictEqual({ kind: 'failure', error: fail(1) });
    expect(refused.runs()).toBe(1);

    const settled = scripted(() => succeed('kept'));
    const second = await run(retry(settled.op, { times: ENDLESS, retryIf: () => false }));
    expect(second).toStrictEqual({ kind: 'ok', value: 'kept' });
    expect(settled.runs()).toBe(1);

    const stopped = scripted<never, Fail>((n) => failWith(fail(n)));
    const third = await run(
      retry(stopped.op, { times: ENDLESS, policy: ({ attempt }) => (attempt < 3 ? 0 : undefined) }),
    );
    expect(third).toStrictEqual({ kind: 'failure', error: fail(3) });
    expect(stopped.runs()).toBe(3);
  });

  it('[PC-042:14] an abort ends a retry with times Infinity at once @DL-463', async () => {
    const clock = fakeClock();
    const subject = scripted<never, Fail>((n) => failWith(fail(n)));
    const host = abortable(retry(subject.op, { times: ENDLESS, delay: 1000 }), clock);
    const pending = host.start();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    expect(subject.runs()).toBe(1);
    host.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(clock.pending()).toStrictEqual([]);
    expect(subject.runs()).toBe(1);
  });
});
