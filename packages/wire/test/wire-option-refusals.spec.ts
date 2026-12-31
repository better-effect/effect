import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { WireOptions } from '../src/index.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

function withOnBuildFailure(value: unknown): WireOptions {
  const options = {};
  Reflect.set(options, 'onBuildFailure', value);
  return options;
}

function refused(got: string): TypeError {
  return new TypeError(`wire: onBuildFailure must be 'retry' or 'keep', got ${got}`);
}

function plain(): { readonly calls: number[]; readonly factories: { readonly a: () => number } } {
  const calls: number[] = [];
  return {
    calls,
    factories: {
      a: () => {
        calls.push(1);
        return 1;
      },
    },
  };
}

describe('wire/option-refusals', () => {
  it('[DL-388] an unknown string throws a TypeError that names the option, both values and the quoted string', () => {
    const { factories } = plain();
    const build = (): unknown => wire(factories, withOnBuildFailure('later'));
    expect(build).toThrow(TypeError);
    expect(build).toThrow(refused("'later'"));
    expect(() => wire(factories, withOnBuildFailure(''))).toThrow(refused("''"));
    expect(() => wire(factories, withOnBuildFailure('Keep'))).toThrow(refused("'Keep'"));
  });

  it('[DL-388] a boolean from untyped code is refused and shows only its type', () => {
    const { factories } = plain();
    expect(() => wire(factories, withOnBuildFailure(false))).toThrow(refused('boolean'));
    expect(() => wire(factories, withOnBuildFailure(true))).toThrow(refused('boolean'));
  });

  it('[DL-388] a number shows its decimal text, including NaN', () => {
    const { factories } = plain();
    expect(() => wire(factories, withOnBuildFailure(5))).toThrow(refused('5'));
    expect(() => wire(factories, withOnBuildFailure(-1.5))).toThrow(refused('-1.5'));
    expect(() => wire(factories, withOnBuildFailure(Number.NaN))).toThrow(refused('NaN'));
  });

  it('[DL-388] null shows null, and a bigint, a symbol, a function and an array show only their type', () => {
    const { factories } = plain();
    const rows: readonly (readonly [unknown, string])[] = [
      [null, 'null'],
      [1n, 'bigint'],
      [Symbol('x'), 'symbol'],
      [() => 'keep', 'function'],
      [['keep'], 'object'],
      [{}, 'object'],
    ];
    for (const [value, got] of rows) {
      expect(() => wire(factories, withOnBuildFailure(value))).toThrow(refused(got));
    }
  });

  it('[DL-388] an object whose toString and Symbol.toPrimitive throw shows only object and neither method runs', () => {
    const { factories } = plain();
    let ran = 0;
    const hostile = {
      toString: (): string => {
        ran += 1;
        return 'keep';
      },
      [Symbol.toPrimitive]: (): string => {
        ran += 1;
        return 'keep';
      },
    };
    expect(() => wire(factories, withOnBuildFailure(hostile))).toThrow(refused('object'));
    expect(ran).toBe(0);
  });

  it('[DL-388] the refusal comes at the call, before a factory runs', async () => {
    const { calls, factories } = plain();
    expect(() => wire(factories, withOnBuildFailure('later'))).toThrow(TypeError);
    await Promise.resolve();
    expect(calls).toStrictEqual([]);
  });

  it('[DL-388] [regression] undefined and a missing option mean retry', async () => {
    const missing = plain();
    expect(assertOk(await run(wire(missing.factories, {}))).a).toBe(1);
    const explicit = plain();
    expect(assertOk(await run(wire(explicit.factories, withOnBuildFailure(undefined)))).a).toBe(1);
    expect(missing.calls).toStrictEqual([1]);
    expect(explicit.calls).toStrictEqual([1]);
  });

  it('[DL-388] [regression] retry and keep are accepted', async () => {
    for (const value of ['retry', 'keep']) {
      const { calls, factories } = plain();
      expect(assertOk(await run(wire(factories, withOnBuildFailure(value)))).a).toBe(1);
      expect(calls).toStrictEqual([1]);
    }
  });

  it('[DL-388] [regression] a factory that is not a function is reported before an unknown option', () => {
    const build = (): unknown =>
      Reflect.apply(wire, undefined, [{ a: 5 }, withOnBuildFailure('later')]);
    expect(build).toThrow(new TypeError('wire: factories must be functions'));
  });
});
