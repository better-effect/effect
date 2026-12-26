import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { ScopeOptions } from '../../kernel/src/scope.ts';
import type { Op, Task } from '../../kernel/src/types.ts';
import { expectType, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { settledPlain } from '../../kernel/test/support/ops.ts';
import {
  changingOption,
  hostileObject,
  withOption,
} from '../../kernel/test/support/untyped-options.ts';
import { NotFound } from './support/scope.ts';
import type { Db } from './support/scope.ts';

function refusedOnExit(got: string): TypeError {
  return new TypeError(`scope: onExit must be 'abort' or 'join', got ${got}`);
}

describe('core/scope', () => {
  it('[SX-01] an unknown onExit throws a TypeError that names onExit, both modes and the value, and the body never runs @DL-388', () => {
    const rows: readonly (readonly [unknown, string])[] = [
      ['detach', "'detach'"],
      ['', "''"],
      ['Join', "'Join'"],
      [5, '5'],
      [true, 'boolean'],
      [null, 'null'],
      [{}, 'object'],
    ];
    let called = false;
    const body = async (): Promise<number> => {
      called = true;
      return Promise.resolve(1);
    };
    for (const [value, got] of rows) {
      const build = (): unknown => scope(body, withOption('onExit', value));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(refusedOnExit(got));
    }
    expect(called).toBe(false);
  });

  it('[SX-02] an onExit object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
    const hostile = hostileObject();
    const build = (): unknown =>
      scope(async () => Promise.resolve(1), withOption('onExit', hostile.value));
    expect(build).toThrow(refusedOnExit('object'));
    expect(hostile.calls()).toBe(0);
  });

  it('[SX-03] an onExit getter is read once and its first value decides @DL-388', () => {
    const options = changingOption('onExit', 'detach', 'join');
    expect(() => scope(async () => Promise.resolve(1), options.value)).toThrow(
      refusedOnExit("'detach'"),
    );
    expect(options.calls()).toBe(1);
  });

  it('[SX-04] [regression] an undefined or missing onExit, abort and join all build a scope @DL-388', () => {
    const accepted: readonly (ScopeOptions | undefined)[] = [
      undefined,
      {},
      withOption('onExit', undefined),
      { onExit: 'abort' },
      { onExit: 'join' },
    ];
    for (const options of accepted) {
      expect(typeof scope(async () => Promise.resolve(1), options)).toBe('function');
    }
  });

  for (const value of [0, -1, Number.NaN, Number.NEGATIVE_INFINITY, '100']) {
    it(`[DL-17] an abandonAfter that is not a positive number of milliseconds, or Infinity, is refused when the scope is built: ${String(value)}`, () => {
      expect(() => {
        Reflect.apply(scope, undefined, [async () => Promise.resolve(1), { abandonAfter: value }]);
      }).toThrow(RangeError);
    });
  }

  it('[DL-28] the scope op carries the body value, the declared errors and the deps', async () => {
    typeOnly(() => {
      const explicit = scope<number, NotFound, { db: Db }>(async () => Promise.resolve(1));
      expectType<Op<number, NotFound, { db: Db }>>()(explicit);
      const nested = scope<number, NotFound, { db: Db }>(async (s) => {
        const inside = op<{ errors: NotFound; deps: { db: Db } }>('inside')(async () =>
          Promise.resolve('x'),
        );
        expectType<Task<string, NotFound>>()(s.spawn(inside));
        const other = op<{ errors: string }>('other')(async () => Promise.resolve('x'));
        // @ts-expect-error -- the scope does not declare this error
        s.spawn(other);
        return Promise.resolve(1);
      });
      return [explicit, nested];
    });
    const missing = new NotFound({ id: '1' });
    const child = op<{ errors: NotFound }>('child')((ctx) => ctx.fail(missing));
    const host = op<{ errors: NotFound }>('host')(async (ctx) =>
      ctx.use(
        scope<number, NotFound>(async (s) => {
          await s.spawn(child).done;
          return 1;
        }),
      ),
    );
    expect(await settledPlain(host)).toStrictEqual({
      kind: 'failure',
      error: missing,
    });
  });
});
