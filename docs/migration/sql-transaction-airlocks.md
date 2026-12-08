# SQL transaction airlocks

`better-effect migrate` writes `airlocks/kysely.ts` or `airlocks/drizzle.ts` when migrated code imports it. Each file exports `transaction(body)`. It runs `body` in one database transaction and gives the body the transaction handle as `deps.db`.

- A value commits.
- A typed failure, a thrown value or an abort rolls back, and the run ends in the same way.
- An error of the database becomes a `DatabaseFailure` from `airlocks/sql-failures.ts`. This includes an error of the rollback.

An abort after COMMIT is sent does not change the result. The file retries nothing.

## Kysely

```ts
import { asResult, op, unwrap } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** The one member of a Kysely database that transaction calls. */
export interface KyselyDatabase<Handle> {
  transaction(): { execute<T>(work: (handle: Handle) => Promise<T>): Promise<T> };
}

/** Runs body in one transaction: a value commits, and every other ending rolls back. */
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R>,
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    let thrownInside: { readonly value: unknown } | undefined;
    let commitSent = false;
    try {
      return await ctx.deps.db.transaction().execute(async (handle) => {
        try {
          const result = await ctx.use(
            asResult(async (deps: R, run) => await body({ ...deps, db: handle }, run)),
          );
          if (result.kind === 'failure') return ctx.fail(result.error);
          const value = unwrap(result);
          ctx.signal.throwIfAborted();
          commitSent = true;
          return value;
        } catch (thrown) {
          thrownInside = { value: thrown };
          throw thrown;
        }
      });
    } catch (thrown) {
      if (thrownInside !== undefined && Object.is(thrownInside.value, thrown)) throw thrown;
      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));
    }
  });
}
```

## Drizzle

```ts
import { asResult, op, unwrap } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** The one member of a Drizzle database that transaction calls. */
export interface DrizzleDatabase<Handle> {
  transaction<T>(work: (handle: Handle) => Promise<T>): Promise<T>;
}

/** Refuses a synchronous driver, which commits before an async body has ended. */
export type TransactionAdmission<Db extends DrizzleDatabase<Db>> =
  Db['transaction'] extends <T>(work: (handle: Db) => T) => T
    ? [synchronousDriverHasNoAsyncTransactions: never]
    : [];

/** Runs body in one transaction: a value commits, and every other ending rolls back. */
export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R>,
  ..._synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    let thrownInside: { readonly value: unknown } | undefined;
    let commitSent = false;
    try {
      return await ctx.deps.db.transaction(async (handle) => {
        try {
          const result = await ctx.use(
            asResult(async (deps: R, run) => await body({ ...deps, db: handle }, run)),
          );
          if (result.kind === 'failure') return ctx.fail(result.error);
          const value = unwrap(result);
          ctx.signal.throwIfAborted();
          commitSent = true;
          return value;
        } catch (thrown) {
          thrownInside = { value: thrown };
          throw thrown;
        }
      });
    } catch (thrown) {
      if (thrownInside !== undefined && Object.is(thrownInside.value, thrown)) throw thrown;
      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));
    }
  });
}
```

## CommitOutcomeUnknown

When the connection breaks during COMMIT, the program cannot know whether the commit landed. The file returns `CommitOutcomeUnknown`. Do not retry before you know the answer. Give each write an idempotency key, or read the row back.

The example reads the row through the `pg` statement airlock. When the row is there, it returns the key. When the row is not there, it keeps the same failure. It does not run the transaction again.

```ts
import { op, recover } from '@better-effect/core';
import { transaction } from '../airlocks/kysely.ts';
import type { KyselyDatabase } from '../airlocks/kysely.ts';
import { pg } from '../airlocks/pg.ts';
import type { DatabaseFailure } from '../airlocks/sql-failures.ts';

export interface OrderDb extends KyselyDatabase<OrderDb> {
  insertOrder(key: string): Promise<void>;
  findOrder(key: string): Promise<boolean>;
}

interface OrderSpec {
  readonly deps: { readonly db: OrderDb; readonly orderKey: string };
  readonly errors: DatabaseFailure;
}

const insertOrder = op<OrderSpec>('insertOrder')(async (ctx) => {
  await ctx.use(pg(async () => await ctx.deps.db.insertOrder(ctx.deps.orderKey)));
  return ctx.deps.orderKey;
});

const findOrder = op<OrderSpec>('findOrder')(
  async (ctx) => await ctx.use(pg(async () => await ctx.deps.db.findOrder(ctx.deps.orderKey))),
);

export const placeOrder = recover(transaction(insertOrder), {
  CommitOutcomeUnknown: (uncertain) =>
    op<OrderSpec>('confirmOrder')(async (ctx) => {
      const found = await ctx.use(findOrder);
      return found ? ctx.deps.orderKey : ctx.fail(uncertain);
    }),
});
```

## Drivers

The Drizzle file refuses a synchronous driver, such as synchronous SQLite, at compile time. The error names `synchronousDriverHasNoAsyncTransactions`. The file does not yet refuse D1 or Neon HTTP, which have no interactive transaction ([#2253](https://github.com/better-effect/effect/issues/2253)).
