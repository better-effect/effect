import { op } from '../../src/index.ts';
import {
  expectNotAssignable,
  expectType,
  typeOnly,
} from '../../../kernel/test/support/expect-type.ts';
import { loadUser } from './fixtures.ts';
import type { DbError, Db, Forbidden, NotFound, User } from './fixtures.ts';

typeOnly(
  op<{ errors: NotFound }>('failOutsideDeclared')(async (ctx) => {
    expectNotAssignable<Parameters<typeof ctx.fail>[0], Forbidden>();
    return Promise.resolve(ctx.now());
  }),
);
typeOnly(
  op('failWithNothingDeclared')(async (ctx) => {
    expectNotAssignable<Parameters<typeof ctx.fail>[0], NotFound>();
    return Promise.resolve(ctx.now());
  }),
);
typeOnly(
  op<{ errors: NotFound; deps: { db: Db } }>('useDbErrorUndeclared')(async (ctx) => {
    // @ts-expect-error -- loadUser can fail with DbError, which is not declared here
    return ctx.use(loadUser('1'));
  }),
);
typeOnly(
  op<{ deps: { db: Db } }>('useNoErrorsDeclared')(async (ctx) => {
    // @ts-expect-error -- NotFound and DbError are not declared
    return ctx.use(loadUser('1'));
  }),
);
typeOnly(
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>('useAllDeclared')(
    async (ctx) => {
      const user = await ctx.use(loadUser('1'));
      expectType<User>()(user);
      return user;
    },
  ),
);
