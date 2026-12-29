import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { scope } from '../src/scope.ts';
import type { Op, Task } from '../src/types.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { settledPlain } from './support/ops.ts';
import { NotFound } from './support/scope.ts';
import type { Db } from './support/scope.ts';

describe('core/scope', () => {
  for (const value of ['detach', '', true]) {
    it(`[DL-28] an unknown onExit is refused when the scope is built: ${String(value)}`, () => {
      let called = false;
      const body = async (): Promise<number> => {
        called = true;
        return Promise.resolve(1);
      };
      expect(() => {
        Reflect.apply(scope, undefined, [body, { onExit: value }]);
      }).toThrow(RangeError);
      expect(called).toBe(false);
    });
  }

  for (const value of [0, -1, Number.NaN, Number.NEGATIVE_INFINITY, '100']) {
    const regression = value === Number.NEGATIVE_INFINITY ? '[regression] ' : '';
    it(`[DL-17] ${regression}an abandonAfter that is not a positive number of milliseconds, or Infinity, is refused when the scope is built: ${String(value)}`, () => {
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
