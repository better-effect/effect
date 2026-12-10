import { run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { scripted, succeed } from './support/ops.ts';

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].filter(isCount)[0] ?? 0;

const BAD_TIMES: readonly (readonly [string, unknown])[] = Object.freeze([
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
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
  expect(outcome).toEqual({ kind: 'ok', value: 1 });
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
});
