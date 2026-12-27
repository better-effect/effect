import {
  asResult,
  all,
  map,
  op,
  orElse,
  provide,
  race,
  recover,
  settle,
  shield,
  tap,
  timeout,
  unreachable,
} from '../../src/index.ts';
import type { Result, TimeoutLimitError } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { returns } from '../support/transform.ts';
import { loadUser } from './fixtures.ts';
import type { Cache, Db, DbError, NotFound, User } from './fixtures.ts';

const cached = op<{ deps: { cache: Cache } }>('cached')(async () => Promise.resolve('cached'));

typeOnly(
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('nested')(async (ctx) => {
    const a = await ctx.use(
      recover(timeout(loadUser('1'), 2000), { TimeoutLimitError: () => undefined }),
    );
    expectType<User | undefined>()(a);
    const b = await ctx.use(timeout(loadUser('1'), 2000, { orElse: () => returns(1) }));
    expectType<User | number>()(b);
    const c = await ctx.use(map(all([loadUser('1'), loadUser('2')]), ([x, y]) => x.id + y.id));
    expectType<string>()(c);
    const d = await ctx.use(
      recover(race([loadUser('1'), timeout(loadUser('2'), 1)]), {
        TimeoutLimitError: (e) => e.ms,
      }),
    );
    expectType<User | number>()(d);
    const f = await ctx.use(orElse(asResult(loadUser('1')), () => returns(1)));
    expectType<Result<User, NotFound | DbError> | number>()(f);
    const g = await ctx.use(shield(tap(provide(loadUser('1'), {}), () => undefined)));
    expectType<User>()(g);
    const i = await ctx.use(
      orElse(loadUser('1'), () => op('later')(async () => Promise.resolve('later'))),
    );
    expectType<User | string>()(i);
    const h = await ctx.use(orElse(loadUser('1'), () => unreachable('bug')));
    expectType<User>()(h);
    // @ts-expect-error -- the fallback op needs cache, which this parent does not declare
    await ctx.use(orElse(loadUser('1'), (e) => (e.name === 'NotFound' ? cached : 0)));
    return 1;
  }),
);

typeOnly(
  op<{ deps: { db: Db } }>('settledTimeout')(async (ctx) => {
    const e = await ctx.use(settle(timeout(loadUser('1'), 1)));
    expectType<Result<User, NotFound | DbError | TimeoutLimitError>>()(e);
    return 1;
  }),
);
