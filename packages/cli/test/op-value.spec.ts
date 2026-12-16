import { op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { valueOfOp, valuedOp } from '../src/op-value.ts';

describe('valueOfOp', () => {
  it('[OPP-01] resolves with the value of an ok op', async () => {
    const value = op('ok-value')(async () => Promise.resolve(42));

    await expect(valueOfOp(value)).resolves.toBe(42);
  });

  it('[OPP-02] rejects with the same value for each kind of defect', async () => {
    const failure = new Error('disk full');
    const failing = op('failing-error')(async () => Promise.resolve(panic(failure)));
    const quota = op('failing-string')(async () => Promise.resolve(panic('quota exceeded')));
    const nothing = op('failing-undefined')(async () => Promise.resolve(panic(undefined)));
    const zero = op('failing-zero')(async () => Promise.resolve(panic(0)));

    await expect(valueOfOp(failing)).rejects.toBe(failure);
    await expect(valueOfOp(quota)).rejects.toBe('quota exceeded');
    await expect(valueOfOp(nothing)).rejects.toBeUndefined();
    await expect(valueOfOp(zero)).rejects.toBe(0);
  });

  it('[OPP-03] rejects with the defect of an inner op that the outer op used', async () => {
    const failure = new Error('inner defect');
    const inner = op('inner-failing')(async () => Promise.resolve(panic(failure)));
    const outer = op('outer-using-inner')(async (ctx) => Promise.resolve(await ctx.use(inner)));

    await expect(valueOfOp(outer)).rejects.toBe(failure);
  });
});

describe('valuedOp', () => {
  it('[OPP-04] calls build with the arguments in order and resolves with the op value', async () => {
    const calls: [number, string][] = [];
    const build = (first: number, second: string): Op<string> => {
      calls.push([first, second]);
      return op('pair')(async () => Promise.resolve(`${String(first)}:${second}`));
    };
    const pair = valuedOp(build);

    await expect(pair(1, 'a')).resolves.toBe('1:a');
    await expect(pair(2, 'b')).resolves.toBe('2:b');
    expect(calls).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
  });

  it('[OPP-05] turns a throw of build into a rejection and never a synchronous throw', async () => {
    const failure = new Error('build failed');
    const build = (): Op<string> => panic(failure);
    const call = valuedOp(build);

    const pending = call();

    await expect(pending).rejects.toBe(failure);
  });
});

describe('valueOfOp with hostile input', () => {
  it('[OPP-06] rejects with a TypeError for a value that is not an op', async () => {
    await expect(Reflect.apply(valueOfOp, undefined, ['x'])).rejects.toThrow(TypeError);
    await expect(Reflect.apply(valueOfOp, undefined, [undefined])).rejects.toThrow(TypeError);
    await expect(Reflect.apply(valueOfOp, undefined, [{}])).rejects.toThrow(TypeError);
  });

  it('[OPP-06] rejects with the error of a getter that throws inside an op', async () => {
    const getterFailure = new Error('getter failed');
    const hostile = {
      get value(): number {
        return panic(getterFailure);
      },
    };
    const reader = op('reads-getter')(async () => Promise.resolve(hostile.value));

    await expect(valueOfOp(reader)).rejects.toBe(getterFailure);
  });
});
