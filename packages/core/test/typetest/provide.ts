import { op, provide, run } from '../../src/index.ts';
import type { Op } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { cache, db } from './fixtures.ts';
import type { Cache, Db } from './fixtures.ts';

typeOnly(async () => {
  const needsBoth = op<{ deps: { db: Db; cache: Cache } }>('needsBoth')(async () =>
    Promise.resolve(1),
  );
  const needsCacheOnly = provide(needsBoth, { db });
  expectType<Op<number, never, Omit<{ db: Db; cache: Cache }, 'db'>>>()(needsCacheOnly);
  await run(needsCacheOnly, { cache });
  // @ts-expect-error -- cache is still required
  await run(needsCacheOnly, {});
  // @ts-expect-error -- cache is still required
  await run(needsCacheOnly);
  await run(provide(needsBoth, { db, cache }));
  // @ts-expect-error -- wrong type for a provided dep
  typeOnly(provide(needsBoth, { db: 1 }));
});
