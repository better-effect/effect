import { op, timeout } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { returns } from '../support/transform.ts';
import { loadUser } from './fixtures.ts';
import type { Db, DbError, NotFound, User } from './fixtures.ts';

typeOnly(
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('timeoutNotDeclared')(async (ctx) => {
    // @ts-expect-error -- TimeoutLimitError is not declared by the parent
    return ctx.use(timeout(loadUser('1'), 5000));
  }),
);
typeOnly(
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('timeoutWithFallback')(async (ctx) => {
    const value = await ctx.use(timeout(loadUser('1'), 5000, { orElse: () => returns(undefined) }));
    expectType<User | undefined>()(value);
    return value;
  }),
);
