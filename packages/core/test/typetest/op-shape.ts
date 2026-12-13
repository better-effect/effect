import { op } from '../../src/index.ts';
import type { Deps, ErrorOf, Op, Result, ValueOf } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { adminPage, db, loadUser, signal } from './fixtures.ts';
import { NotFound } from './fixtures.ts';
import type { Db, DbError, Forbidden, User } from './fixtures.ts';

type Loaded = ValueOf<ReturnType<typeof loadUser>>;
type Failed = ErrorOf<ReturnType<typeof loadUser>>;
type Needed = Deps<ReturnType<typeof loadUser>>;
declare const loaded: Loaded;
declare const failed: Failed;
declare const needed: Needed;

typeOnly(async () => {
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(loadUser('1'));
  expectType<Op<{ user: User; at: number }, NotFound | DbError | Forbidden, { db: Db }>>()(
    adminPage('1'),
  );
  expectType<User>()(loaded);
  expectType<NotFound | DbError>()(failed);
  expectType<{ db: Db }>()(needed);

  const found = op<{ errors: NotFound; deps: { db: Db } }>('found')(async (ctx) => {
    const rows = await ctx.deps.db.query('select 1', [], { signal: ctx.signal });
    return rows[0] ?? ctx.fail(new NotFound({ id: '1' }));
  });
  expectType<Op<User, NotFound, { db: Db }>>()(found);
  const composed = op<{ errors: NotFound | DbError; deps: { db: Db } }>('composed')(async (ctx) => {
    const user = await ctx.use(loadUser('1'));
    return { user, at: ctx.now() };
  });
  expectType<Op<{ user: User; at: number }, NotFound | DbError, { db: Db }>>()(composed);

  const plain = op('plain')(async (ctx) => Promise.resolve(ctx.now()));
  expectType<Op<number>>()(plain);

  const byHand: Op<number> = async () => Promise.resolve({ kind: 'ok', value: 1 });
  expectType<Op<number>>()(byHand);

  const p1: Promise<Result<User, NotFound | DbError>> = loadUser('1')({ db });
  const p2 = loadUser('1')({ db }, { signal });
  expectType<Promise<Result<User, NotFound | DbError>>>()(p1);
  expectType<Promise<Result<User, NotFound | DbError>>>()(p2);
  // @ts-expect-error -- the old call shape (an AbortSignal as the second argument) is gone
  await loadUser('1')({ db }, signal);
});
