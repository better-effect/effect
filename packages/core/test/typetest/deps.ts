import { op } from '../../src/index.ts';
import { expectNotAssignable, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { loadUser } from './fixtures.ts';
import type { Cache, Db, DbError, NotFound } from './fixtures.ts';

const needsCache = op<{ deps: { cache: Cache } }>('needsCache')(async (ctx) =>
  Promise.resolve(ctx.deps.cache.get('k')),
);

typeOnly(
  op<{ errors: NotFound | DbError }>('dbMissing')(async (ctx) => {
    // @ts-expect-error -- db is missing from the parent's deps
    return ctx.use(loadUser('1'));
  }),
);
typeOnly(
  op<{ deps: { db: Db } }>('cacheMissing')(async (ctx) => {
    // @ts-expect-error -- cache is missing from the parent's deps
    return ctx.use(needsCache);
  }),
);
typeOnly(
  op<{ deps: { db: Db; cache: Cache } }>('bothDeclared')(async (ctx) => ctx.use(needsCache)),
);
typeOnly(
  op<{ errors: NotFound | DbError; deps: { db: string } }>('dbWrongType')(async (ctx) => {
    // @ts-expect-error -- db has the wrong type for the sub-op
    return ctx.use(loadUser('1'));
  }),
);
typeOnly(
  op<{ deps: { db: Db } }>('cacheNotDeclared')(async (ctx) => {
    expectNotAssignable<keyof typeof ctx.deps, 'cache'>();
    return Promise.resolve(ctx.now());
  }),
);
