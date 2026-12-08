import { recover } from '../../src/index.ts';
import type { Op } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { adminPage } from './fixtures.ts';
import type { Db, DbError, NotFound, User } from './fixtures.ts';

typeOnly(() => {
  const partial = recover(adminPage('42'), { Forbidden: () => 0 });
  expectType<Op<{ user: User; at: number } | number, NotFound | DbError, { db: Db }>>()(partial);
  const everything = recover(adminPage('42'), {
    NotFound: () => 0,
    DbError: () => 0,
    Forbidden: () => 0,
  });
  expectType<Op<{ user: User; at: number } | number, never, { db: Db }>>()(everything);
  // @ts-expect-error -- Missing is not a tag of the failures
  typeOnly(recover(adminPage('42'), { Missing: () => 0 }));
});
