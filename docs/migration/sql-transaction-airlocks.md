# SQL transaction airlocks

`airlocks/kysely.ts` and `airlocks/drizzle.ts` are the transaction recipes of an upgraded app. The generate stage writes a file when a migrated file imports it. The app owns that file from then on. `transaction(body)` runs the whole body in one database transaction. A bad ending rolls the transaction back and returns the same typed failure.

## The Kysely module

```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** A Kysely database whose transaction callback receives the handle. */
export interface KyselyDatabase<Handle> {
  transaction(): {
    execute<T>(work: (handle: Handle) => Promise<T>): Promise<T>;
  };
}

/** Runs one body in one Kysely transaction. */
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R>,
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    let commitSent = false;
    let fromBody: { readonly failure?: E; readonly thrown?: unknown } | undefined;
    try {
      return await ctx.deps.db.transaction().execute(async (handle) => {
        try {
          const result = await body(
            { ...ctx.deps, db: handle },
            { signal: ctx.signal, attempt: ctx.attempt },
          );
          if (result.kind === 'failure') {
            fromBody = { failure: result.error };
            throw result.error;
          }
          if (result.kind !== 'ok') {
            const value: unknown = result.kind === 'defect' ? result.defect : result.reason;
            fromBody = { thrown: value };
            throw value;
          }
          if (ctx.signal.aborted) {
            const reason: unknown = ctx.signal.reason;
            fromBody = { thrown: reason };
            throw reason;
          }
          commitSent = true;
          return result.value;
        } catch (thrown) {
          if (fromBody === undefined) fromBody = { thrown };
          throw thrown;
        }
      });
    } catch (thrown) {
      if (fromBody?.failure !== undefined && thrown === fromBody.failure) {
        return ctx.fail(fromBody.failure);
      }
      if (fromBody?.thrown !== undefined && thrown === fromBody.thrown) throw thrown;
      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));
    }
  });
}
```

## The Drizzle module

```ts
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** A Drizzle database whose transaction callback receives the handle. */
export interface DrizzleDatabase<Handle> {
  transaction<T>(work: (handle: Handle) => Promise<T>): Promise<T>;
}

type SynchronousTransaction<Db> = <T>(work: (handle: Db) => T) => T;

/** Refuses a synchronous driver, which has no async transaction. */
export type TransactionAdmission<Db> = Db extends {
  readonly transaction: SynchronousTransaction<Db>;
}
  ? [synchronousDriverHasNoAsyncTransactions: never]
  : [];

/** Runs one body in one Drizzle transaction. */
export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R>,
  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    let commitSent = false;
    let fromBody: { readonly failure?: E; readonly thrown?: unknown } | undefined;
    try {
      return await ctx.deps.db.transaction(async (handle) => {
        try {
          const result = await body(
            { ...ctx.deps, db: handle },
            { signal: ctx.signal, attempt: ctx.attempt },
          );
          if (result.kind === 'failure') {
            fromBody = { failure: result.error };
            throw result.error;
          }
          if (result.kind !== 'ok') {
            const value: unknown = result.kind === 'defect' ? result.defect : result.reason;
            fromBody = { thrown: value };
            throw value;
          }
          if (ctx.signal.aborted) {
            const reason: unknown = ctx.signal.reason;
            fromBody = { thrown: reason };
            throw reason;
          }
          commitSent = true;
          return result.value;
        } catch (thrown) {
          if (fromBody === undefined) fromBody = { thrown };
          throw thrown;
        }
      });
    } catch (thrown) {
      if (fromBody?.failure !== undefined && thrown === fromBody.failure) {
        return ctx.fail(fromBody.failure);
      }
      if (fromBody?.thrown !== undefined && thrown === fromBody.thrown) throw thrown;
      return ctx.fail(toDatabaseFailure(thrown, { commitSent }));
    }
  });
}
```

## CommitOutcomeUnknown

When the connection fails after COMMIT was sent, the result is `CommitOutcomeUnknown`. Check whether the commit landed before a retry. Use an idempotency key, or read the row back.

A synchronous SQLite driver is a compile error. The Drizzle file does not yet refuse D1 or Neon HTTP. Those drivers have no interactive transaction (#2253).

```ts
import { op, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { pg } from '../airlocks/pg.ts';
import { transaction } from '../airlocks/kysely.ts';
import type { DatabaseFailure } from '../airlocks/sql-failures.ts';

export interface OrderDb {
  insertOrder(key: string): Promise<void>;
  findOrder(key: string): Promise<boolean>;
  transaction(): { execute<T>(work: (handle: OrderDb) => Promise<T>): Promise<T> };
}

type OrderDeps = { readonly db: OrderDb; readonly orderKey: string };

const insertOrder = transaction(
  op<{ errors: DatabaseFailure; deps: OrderDeps }>('insertOrder')(async (ctx) => {
    await ctx.use(pg(() => ctx.deps.db.insertOrder(ctx.deps.orderKey)));
    return ctx.deps.orderKey;
  }),
);

export const placeOrder: Op<string, DatabaseFailure, OrderDeps> = op<{
  errors: DatabaseFailure;
  deps: OrderDeps;
}>('placeOrder')(async (ctx) => {
  const outcome = await ctx.use(settle(insertOrder));
  if (outcome.kind === 'ok') return outcome.value;
  if (outcome.kind !== 'failure' || outcome.error.name !== 'CommitOutcomeUnknown') {
    if (outcome.kind === 'failure') return ctx.fail(outcome.error);
    const value: unknown = outcome.kind === 'defect' ? outcome.defect : outcome.reason;
    throw value;
  }
  const found = await ctx.use(pg(() => ctx.deps.db.findOrder(ctx.deps.orderKey)));
  if (found) return ctx.deps.orderKey;
  return ctx.fail(outcome.error);
});
```
