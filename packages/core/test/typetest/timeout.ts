import { op, recover, timeout } from '../../src/index.ts';
import type { Op, TimeoutLimitError } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { returns } from '../support/transform.ts';
import { loadUser } from './fixtures.ts';
import type { Db, DbError, NotFound, User } from './fixtures.ts';

typeOnly(() => {
  const bare = timeout(loadUser('1'), 5000);
  expectType<Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }>>()(bare);
  const withFallback = timeout(loadUser('1'), 5000, {
    orElse: () => returns(undefined),
  });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(withFallback);
  const handled = recover(bare, {
    TimeoutLimitError: (e) => {
      expectType<number>()(e.ms);
      return undefined;
    },
  });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(handled);

  // @ts-expect-error -- durations are millisecond numbers only
  typeOnly(timeout(loadUser('1'), '5 seconds'));
  // @ts-expect-error -- the fallback lives in the trailing options object
  typeOnly(timeout(loadUser('1'), 5000, () => undefined));
});

typeOnly(
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('timeoutUndeclared')(async (ctx) => {
    // @ts-expect-error -- a bare timeout adds TimeoutLimitError, which the parent does not declare
    return ctx.use(timeout(loadUser('1'), 5000));
  }),
);
