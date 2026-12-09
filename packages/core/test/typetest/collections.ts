import { all, allSettled, any, op, race } from '../../src/index.ts';
import type { Op, Result } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { loadUser } from './fixtures.ts';
import type { Cache, Db, DbError, NotFound, User } from './fixtures.ts';

const one = op('one')(async () => Promise.resolve(1));
const two = op<{ errors: NotFound }>('two')(async () => Promise.resolve('2'));
const three = op<{ deps: { cache: Cache } }>('three')(async () => Promise.resolve(true));

typeOnly(() => {
  expectType<Op<[number, string, boolean], NotFound, { cache: Cache }>>()(all([one, two, three]));
  expectType<Op<{ a: number; b: string; c: boolean }, NotFound, { cache: Cache }>>()(
    all({ a: one, b: two, c: three }, { concurrency: 2 }),
  );
  expectType<Op<User[], NotFound | DbError, { db: Db }>>()(
    all(
      ['1', '2'].map((id) => loadUser(id)),
      { concurrency: 'unbounded' },
    ),
  );
  expectType<Op<number[]>>()(all(new Set([one, one])));
  expectType<Op<[Result<number, never>, Result<string, NotFound>]>>()(allSettled([one, two]));
  expectType<Op<{ a: Result<number, never>; b: Result<string, NotFound> }>>()(
    allSettled({ a: one, b: two }),
  );
  expectType<Op<number | string, NotFound>>()(race([one, two]));
  expectType<Op<number | string | boolean, NotFound, { cache: Cache }>>()(any([one, two, three]));

  // @ts-expect-error -- concurrency is a number or unbounded
  typeOnly(all([one], { concurrency: 'sequential' }));
});

typeOnly(
  op('twoNeedCache')(async (ctx) => {
    // @ts-expect-error -- three needs cache
    return ctx.use(all([one, three]));
  }),
);
typeOnly(
  op('twoCanFail')(async (ctx) => {
    // @ts-expect-error -- two can fail with NotFound
    return ctx.use(all([one, two]));
  }),
);
typeOnly(op('settledNeverFails')(async (ctx) => ctx.use(allSettled([one, two]))));
