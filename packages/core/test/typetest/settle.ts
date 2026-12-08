import { asResult, op, run, settle, shield } from '../../src/index.ts';
import type { Op, Result } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { db, Forbidden, loadUser } from './fixtures.ts';
import type { Db, DbError, NotFound, User } from './fixtures.ts';

typeOnly(async () => {
  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(settle(loadUser('1')));
  const body = op<{ deps: { db: Db } }>('body')(async (ctx) => {
    const outcome = await ctx.use(settle(loadUser('1')));
    switch (outcome.kind) {
      case 'ok':
        return outcome.value.id;
      case 'failure':
        return outcome.error.name;
      case 'defect':
        return String(outcome.defect);
      case 'aborted':
        return String(outcome.reason);
      default:
        return outcome satisfies never;
    }
  });
  expectType<Op<string, never, { db: Db }>>()(body);

  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(asResult(loadUser('1')));
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(shield(loadUser('1')));

  const outcome = await run(settle(loadUser('1')), { db });
  // @ts-expect-error -- value exists only on kind ok
  typeOnly(() => outcome.value);
  // @ts-expect-error -- settle returns an op, not a promise
  await settle(loadUser('1')).kind;
});

typeOnly(
  op<{ errors: Forbidden; deps: { db: Db } }>('useResult')(async (ctx) => {
    const res = await ctx.use(asResult(loadUser('1')));
    if (res.kind !== 'ok') return ctx.fail(new Forbidden());
    // @ts-expect-error -- use takes an op, never a Result
    await ctx.use(res);
    return res.value;
  }),
);
