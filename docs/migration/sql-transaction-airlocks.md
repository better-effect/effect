# SQL transaction airlocks

`airlocks/kysely.ts` and `airlocks/drizzle.ts` are the transaction recipes of an upgraded app. The generate stage writes a file when a migrated file imports it. The app owns that file from then on. `transaction(body)` runs the whole body in one database transaction. A bad ending rolls the transaction back and returns the same typed failure. After a deadlock or a serialization failure, the whole body runs again: see [Retry](#retry).

## The Kysely module

```ts
import {
  AIRLOCK_RETRY_BASE,
  AIRLOCK_RETRY_FACTOR,
  AIRLOCK_RETRY_MAX_DELAY,
  AIRLOCK_RETRY_TIMES,
  err,
  ok,
  op,
} from '@better-effect/core';
import type { Err, Idempotent, Ok, Op } from '@better-effect/core';
import { Deadlock, SerializationFailure, toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** True for the handle of an open transaction: only its owner runs the whole body again. */
function isTransactionHandle(db: object): boolean {
  return Reflect.get(db, 'isTransaction') === true;
}

function isConflict(failure: unknown): boolean {
  return failure instanceof Deadlock || failure instanceof SerializationFailure;
}

/** A Kysely database whose transaction callback receives the handle. */
export interface KyselyDatabase<Handle> {
  transaction(): {
    execute<T>(work: (handle: Handle) => Promise<T>): Promise<T>;
  };
}

/** Runs one body in one Kysely transaction. */
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R> & Idempotent,
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    const once = async (attempt: number): Promise<Ok<A> | Err<E | DatabaseFailure>> => {
      let commitSent = false;
      let fromBody:
        | { readonly kind: 'failure'; readonly error: E }
        | { readonly kind: 'threw' }
        | undefined;
      try {
        const committed = await ctx.deps.db.transaction().execute(async (handle) => {
          try {
            const result = await body({ ...ctx.deps, db: handle }, { signal: ctx.signal, attempt });
            if (result.kind === 'failure') {
              fromBody = { kind: 'failure', error: result.error };
              throw result.error;
            }
            if (result.kind !== 'ok') {
              const value: unknown = result.kind === 'defect' ? result.defect : result.reason;
              throw value;
            }
            if (ctx.signal.aborted) {
              const reason: unknown = ctx.signal.reason;
              throw reason;
            }
            commitSent = true;
            return result.value;
          } catch (thrown) {
            if (fromBody === undefined) fromBody = { kind: 'threw' };
            throw thrown;
          }
        });
        return ok(committed);
      } catch (thrown) {
        if (fromBody?.kind === 'failure' && thrown === fromBody.error) {
          return err(fromBody.error);
        }
        if (fromBody?.kind === 'threw') throw thrown;
        return err(toDatabaseFailure(thrown, { commitSent }));
      }
    };
    const mayRetry = body.idempotent === true && !isTransactionHandle(ctx.deps.db);
    const extraTries = mayRetry ? AIRLOCK_RETRY_TIMES : 0;
    for (let retried = 0; ; retried += 1) {
      const result = await once(ctx.attempt + retried);
      if (result.kind === 'ok') return result.value;
      if (retried >= extraTries || !isConflict(result.error)) return ctx.fail(result.error);
      const ceiling = Math.min(
        AIRLOCK_RETRY_MAX_DELAY,
        AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** retried,
      );
      await ctx.sleep(Math.ceil(ctx.random() * ceiling));
    }
  });
}
```

## The Drizzle module

```ts
import {
  AIRLOCK_RETRY_BASE,
  AIRLOCK_RETRY_FACTOR,
  AIRLOCK_RETRY_MAX_DELAY,
  AIRLOCK_RETRY_TIMES,
  err,
  ok,
  op,
} from '@better-effect/core';
import type { Err, Idempotent, Ok, Op } from '@better-effect/core';
import { Deadlock, SerializationFailure, toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';

/** True for the handle of an open transaction: only its owner runs the whole body again. */
function isTransactionHandle(db: object): boolean {
  return typeof Reflect.get(db, 'rollback') === 'function';
}

function isConflict(failure: unknown): boolean {
  return failure instanceof Deadlock || failure instanceof SerializationFailure;
}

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
  body: Op<A, E, R> & Idempotent,
  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    const once = async (attempt: number): Promise<Ok<A> | Err<E | DatabaseFailure>> => {
      let commitSent = false;
      let fromBody:
        | { readonly kind: 'failure'; readonly error: E }
        | { readonly kind: 'threw' }
        | undefined;
      try {
        const committed = await ctx.deps.db.transaction(async (handle) => {
          try {
            const result = await body({ ...ctx.deps, db: handle }, { signal: ctx.signal, attempt });
            if (result.kind === 'failure') {
              fromBody = { kind: 'failure', error: result.error };
              throw result.error;
            }
            if (result.kind !== 'ok') {
              const value: unknown = result.kind === 'defect' ? result.defect : result.reason;
              throw value;
            }
            if (ctx.signal.aborted) {
              const reason: unknown = ctx.signal.reason;
              throw reason;
            }
            commitSent = true;
            return result.value;
          } catch (thrown) {
            if (fromBody === undefined) fromBody = { kind: 'threw' };
            throw thrown;
          }
        });
        return ok(committed);
      } catch (thrown) {
        if (fromBody?.kind === 'failure' && thrown === fromBody.error) {
          return err(fromBody.error);
        }
        if (fromBody?.kind === 'threw') throw thrown;
        return err(toDatabaseFailure(thrown, { commitSent }));
      }
    };
    const mayRetry = body.idempotent === true && !isTransactionHandle(ctx.deps.db);
    const extraTries = mayRetry ? AIRLOCK_RETRY_TIMES : 0;
    for (let retried = 0; ; retried += 1) {
      const result = await once(ctx.attempt + retried);
      if (result.kind === 'ok') return result.value;
      if (retried >= extraTries || !isConflict(result.error)) return ctx.fail(result.error);
      const ceiling = Math.min(
        AIRLOCK_RETRY_MAX_DELAY,
        AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** retried,
      );
      await ctx.sleep(Math.ceil(ctx.random() * ceiling));
    }
  });
}
```

## Retry

`transaction` retries two failures: `Deadlock` and `SerializationFailure`. The database rolled the transaction back, so the whole body runs again from its first statement, in a new transaction. There are at most 3 extra tries. The wait before each one is random, up to 100, 200 and 400 milliseconds. When the last try fails too, its typed failure comes back. An abort during a wait ends the run, and no new transaction opens.

- Mark the body: `transaction(idempotent(body))`. A body without the mark does not compile.
- Do only database work in the body. A rollback does not take back an e-mail or an API call, so a retry sends it again. Do that work after the transaction.
- A nested transaction does not retry. It leaves the retry to the outer transaction, which runs again as a whole when `transaction` opened it. When the app opened the outer transaction itself, the body runs once, and the app decides what to do with the failure.
- Do not wrap the result in `retry` for the same two failures. The tries multiply.

## CommitOutcomeUnknown

When the connection fails after COMMIT was sent, the result is `CommitOutcomeUnknown`. Check whether the commit landed before a retry. Use an idempotency key, or read the row back.

A synchronous SQLite driver is a compile error. The Drizzle file does not yet refuse D1 or Neon HTTP. Those drivers have no interactive transaction (#2253).

```ts
import { idempotent, op, settle } from '@better-effect/core';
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
  idempotent(
    op<{ errors: DatabaseFailure; deps: OrderDeps }>('insertOrder')(async (ctx) => {
      await ctx.use(pg(() => ctx.deps.db.insertOrder(ctx.deps.orderKey)));
      return ctx.deps.orderKey;
    }),
  ),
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
