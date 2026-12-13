import { map, mapError, op, orElse, recover, tap } from '../../src/index.ts';
import type { Op } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { returns } from '../support/transform.ts';
import { adminPage, loadUser } from './fixtures.ts';
import type { Cache, Db, DbError, Forbidden, NotFound, User } from './fixtures.ts';

typeOnly(() => {
  const page = recover(adminPage('42'), { Forbidden: () => '/login' as const });
  expectType<Op<{ user: User; at: number } | '/login', NotFound | DbError, { db: Db }>>()(page);

  const total = recover(adminPage('42'), {
    Forbidden: () => 1,
    NotFound: (e) => e.id,
    DbError: () => 2,
  });
  expectType<Op<{ user: User; at: number } | number | string, never, { db: Db }>>()(total);

  const handled = recover(adminPage('42'), {
    NotFound: (e) => {
      expectType<NotFound>()(e);
      return 0;
    },
  });
  expectType<Op<{ user: User; at: number } | number, DbError | Forbidden, { db: Db }>>()(handled);

  const fallback = op<{ errors: Forbidden; deps: { cache: Cache } }>('fallback')(async () =>
    Promise.resolve('cached'),
  );
  const viaOp = orElse(loadUser('1'), () => fallback);
  expectType<Op<string | User, Forbidden, { db: Db } & { cache: Cache }>>()(viaOp);

  const safe = orElse(loadUser('1'), () => returns(undefined));
  expectType<Op<User | undefined, never, { db: Db }>>()(safe);

  expectType<Op<string, NotFound | DbError, { db: Db }>>()(map(loadUser('1'), (u) => u.id));
  expectType<Op<User, 'NotFound' | 'DbError', { db: Db }>>()(
    mapError(loadUser('1'), (e) => e.name),
  );
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(tap(loadUser('1'), () => undefined));

  // @ts-expect-error -- Missing is not a tag this op can fail with
  typeOnly(recover(adminPage('42'), { Missing: () => 0 }));
  // @ts-expect-error -- TimeoutLimitError cannot occur in adminPage
  typeOnly(recover(adminPage('42'), { Forbidden: () => 0, TimeoutLimitError: () => 0 }));
});

typeOnly(
  op<{ deps: { db: Db } }>('stillDbError')(async (ctx) => {
    // @ts-expect-error -- DbError is still possible after handling two tags
    return ctx.use(recover(adminPage('42'), { Forbidden: () => 1, NotFound: () => 2 }));
  }),
);
