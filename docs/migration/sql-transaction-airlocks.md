# SQL transaction airlocks

`airlocks/kysely.ts` and `airlocks/drizzle.ts` are the transaction recipes of an upgraded app. The generate stage writes a file when a migrated file imports it. The app owns that file from then on. `transaction(body)` runs the whole body in one database transaction. A bad ending rolls the transaction back and returns the same typed failure. After a deadlock or a serialization failure, the whole body runs again: see [Retry](#retry).

## The Kysely module

```ts reference
import { op, resource } from '@better-effect/core';
import type { Idempotent, Op } from '@better-effect/core';
import { Deadlock, SerializationFailure, toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';
import { database } from '../src/policies.ts';

const TRANSACTION: unique symbol = Symbol.for('better-effect/airlocks/transaction');
const empty = op('transactionCleanup')(async () => undefined);

type Caught = { readonly error: unknown } | undefined;
type Ending<A, E> =
  | { readonly kind: 'ok'; readonly value: A }
  | { readonly kind: 'failure'; readonly error: E }
  | { readonly kind: 'threw'; readonly thrown: unknown };

/** What an outer transaction and its savepoints share; a failed savepoint cleanup breaks it. */
interface TransactionRoot {
  broken: Caught;
  savepoints: number;
  readonly control: (step: SavepointStep, name: string) => Promise<unknown>;
}

interface TransactionState {
  ended: boolean;
  readonly parent: TransactionState | undefined;
  readonly root: TransactionRoot;
}

interface TransactionRun<R extends { readonly db: object }> {
  readonly deps: R;
  readonly db: R['db'];
  readonly signal: AbortSignal;
  readonly cleanup: { failed: Caught };
}

function isState(value: unknown): value is TransactionState {
  return typeof value === 'object' && value !== null && 'ended' in value && 'root' in value;
}

function stateOf(db: object): TransactionState | undefined {
  const state: unknown = Reflect.get(db, TRANSACTION);
  return isState(state) ? state : undefined;
}

function hasEnded(state: TransactionState | undefined): boolean {
  return state !== undefined && (state.ended || hasEnded(state.parent));
}

function endedError(): Error {
  return new Error(
    'This transaction has already ended; start a new transaction instead of using its handle.',
  );
}

/** A view of the handle that refuses every member once its transaction has ended. */
function guarded<Db extends object>(db: Db, state: TransactionState): Db {
  return new Proxy(db, {
    get(target, key): unknown {
      if (key === TRANSACTION) return state;
      if (hasEnded(state) && key !== 'then' && typeof key !== 'symbol') throw endedError();
      const member: unknown = Reflect.get(target, key, target);
      if (typeof member !== 'function') return member;
      return new Proxy(member, {
        apply: (method, _self, args: unknown[]): unknown => Reflect.apply(method, target, args),
      });
    },
  });
}

function isConflict(failure: unknown): boolean {
  return failure instanceof Deadlock || failure instanceof SerializationFailure;
}

async function endingOf<A, E, R>(
  body: Op<A, E, R>,
  deps: R,
  signal: AbortSignal,
  attempt: number,
): Promise<Ending<A, E>> {
  try {
    const result = await body(deps, { signal, attempt });
    if (result.kind === 'failure') return { kind: 'failure', error: result.error };
    if (result.kind === 'defect') return { kind: 'threw', thrown: result.defect };
    if (result.kind === 'aborted') return { kind: 'threw', thrown: result.reason };
    if (signal.aborted) return { kind: 'threw', thrown: signal.reason };
    return { kind: 'ok', value: result.value };
  } catch (thrown) {
    return { kind: 'threw', thrown };
  }
}

/** A value of a broken transaction becomes the cleanup error that broke it. */
function unlessBroken<A, E>(ending: Ending<A, E>, root: TransactionRoot): Ending<A, E> {
  if (ending.kind !== 'ok' || root.broken === undefined) return ending;
  return { kind: 'threw', thrown: root.broken.error };
}

/** Runs the body once: a deadlock comes back as a failure, so the body needs no mark. */
export interface TransactionWithoutRetry {
  readonly retryOnError: false;
}

type SavepointStep = 'savepoint' | 'rollbackToSavepoint' | 'releaseSavepoint';

export interface KyselyCommand<T> {
  execute(): Promise<T>;
}

/** The commands of a transaction that startTransaction() opened. */
export interface KyselyControlledTransaction {
  commit(): KyselyCommand<unknown>;
  rollback(): KyselyCommand<unknown>;
  savepoint(name: string): KyselyCommand<unknown>;
  rollbackToSavepoint(name: string): KyselyCommand<unknown>;
  releaseSavepoint(name: string): KyselyCommand<unknown>;
}

export interface KyselyTransactionBuilder<Handle> {
  execute(): Promise<Handle & KyselyControlledTransaction>;
}

export interface KyselyConnection<Handle> {
  startTransaction(): KyselyTransactionBuilder<Handle>;
}

/** A Kysely database whose connection starts a transaction with the given handle. */
export interface KyselyDatabase<Handle> {
  readonly isTransaction: boolean;
  connection(): {
    execute<T>(
      work: (connection: KyselyConnection<Handle>) => Promise<T>,
      options?: { readonly signal?: AbortSignal },
    ): Promise<T>;
  };
}

/** True when the Kysely driver does not have the savepoint method that was called. */
function isUnsupported(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /^The .+ method is not supported by this driver$/.test(error.message);
}

/** Refuses a transaction that the app started: this file cannot control how it ends. */
function refuseForeign(db: { readonly isTransaction: boolean; connection(): unknown }): void {
  if (!db.isTransaction) return;
  let cause: unknown;
  try {
    db.connection();
  } catch (thrown) {
    cause = thrown;
  }
  throw new Error(
    'transaction: this Kysely transaction was not started by this file; call transaction on the database, not on a transaction of the app.',
    { cause },
  );
}

/** Runs a cleanup command, keeps the first error, and says whether the command worked. */
async function cleaned(
  cleanup: { failed: Caught },
  command: () => Promise<unknown>,
): Promise<boolean> {
  try {
    await command();
    return true;
  } catch (error) {
    cleanup.failed ??= { error };
    return false;
  }
}

async function releaseSavepoint(root: TransactionRoot, name: string): Promise<void> {
  try {
    await root.control('releaseSavepoint', name);
  } catch (error) {
    if (!isUnsupported(error)) throw error;
  }
}

async function onConnection<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  connection: KyselyConnection<R['db']>,
  body: Op<A, E, R>,
  run: TransactionRun<R>,
  attempt: number,
): Promise<Ending<A, E | DatabaseFailure>> {
  let handle: R['db'] & KyselyControlledTransaction;
  try {
    handle = await connection.startTransaction().execute();
  } catch (cause) {
    return { kind: 'failure', error: toDatabaseFailure(cause) };
  }
  const trx: KyselyControlledTransaction = handle;
  const rollback = async () => cleaned(run.cleanup, async () => trx.rollback().execute());
  const root: TransactionRoot = {
    broken: undefined,
    savepoints: 0,
    control: (step, name) => trx[step](name).execute(),
  };
  const state: TransactionState = { ended: false, parent: undefined, root };
  const deps = { ...run.deps, db: guarded<R['db']>(handle, state) };
  const ending = unlessBroken(await endingOf(body, deps, run.signal, attempt), root);
  state.ended = true;
  if (ending.kind !== 'ok') {
    await rollback();
    return ending;
  }
  try {
    await trx.commit().execute();
    return ending;
  } catch (cause) {
    await rollback();
    return { kind: 'failure', error: toDatabaseFailure(cause, { commitSent: true }) };
  }
}

/** Runs the whole transaction once, on one connection of the pool. */
async function runOnce<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R>,
  run: TransactionRun<R>,
  attempt: number,
): Promise<Ending<A, E | DatabaseFailure>> {
  const { cleanup, db, signal } = run;
  let ending: Ending<A, E | DatabaseFailure> | undefined;
  const work = async (connection: KyselyConnection<R['db']>) => {
    ending = await onConnection(connection, body, run, attempt);
    return ending;
  };
  try {
    return await db.connection().execute(work, { signal });
  } catch (cause) {
    if (ending !== undefined) {
      cleanup.failed ??= { error: cause };
      return ending;
    }
    if (signal.aborted) return { kind: 'threw', thrown: signal.reason };
    return { kind: 'failure', error: toDatabaseFailure(cause) };
  }
}

/** Runs a nested call in a savepoint of its parent; the outer transaction stays open. */
async function runNested<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R>,
  run: TransactionRun<R>,
  parent: TransactionState,
  attempt: number,
): Promise<Ending<A, E | DatabaseFailure>> {
  const { cleanup, db, signal } = run;
  const { root } = parent;
  root.savepoints += 1;
  const name = `be_sp_${String(root.savepoints)}`;
  try {
    await root.control('savepoint', name);
  } catch (cause) {
    if (!isUnsupported(cause)) return { kind: 'failure', error: toDatabaseFailure(cause) };
    throw new Error(
      'transaction: this Kysely driver has no savepoints, so a nested transaction cannot run.',
      { cause },
    );
  }
  const state: TransactionState = { ended: false, parent, root };
  const deps = { ...run.deps, db: guarded<R['db']>(db, state) };
  const ending = await endingOf(body, deps, signal, attempt);
  state.ended = true;
  if (hasEnded(parent)) throw endedError();
  const undo = async () => root.control('rollbackToSavepoint', name);
  const settled = ending.kind === 'ok' || (await cleaned(cleanup, undo));
  if (settled) await cleaned(cleanup, async () => releaseSavepoint(root, name));
  root.broken ??= cleanup.failed;
  return ending;
}

/** Runs one body in one Kysely transaction, or in a savepoint when it is nested. */
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R> & Idempotent,
): NoInfer<Op<A, E | DatabaseFailure, R>>;
/** Runs one body once in one Kysely transaction, or in a savepoint when it is nested. */
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R>,
  options: TransactionWithoutRetry,
): NoInfer<Op<A, E | DatabaseFailure, R>>;
export function transaction<A, E, R extends { readonly db: KyselyDatabase<R['db']> }>(
  body: Op<A, E, R> & Partial<Idempotent>,
  options?: TransactionWithoutRetry,
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    const cleanup: { failed: Caught } = { failed: undefined };
    const raise = (): void => {
      if (cleanup.failed !== undefined) throw cleanup.failed.error;
    };
    await using _cleanup = await ctx.use(resource(empty, raise, { releaseDeadline: Infinity }));
    const finish = (ending: Ending<A, E | DatabaseFailure>): A => {
      if (ending.kind === 'ok') return ending.value;
      if (ending.kind === 'failure') return ctx.fail(ending.error);
      throw ending.thrown;
    };
    const { db } = ctx.deps;
    const run: TransactionRun<R> = { deps: ctx.deps, db, signal: ctx.signal, cleanup };
    const state = stateOf(db);
    if (state !== undefined) {
      if (hasEnded(state)) throw endedError();
      return finish(await runNested(body, run, state, ctx.attempt));
    }
    refuseForeign(db);
    const mayRetry = options?.retryOnError !== false && body.idempotent === true;
    const extraTries = mayRetry ? database.times : 0;
    if (!Number.isSafeInteger(extraTries) || extraTries < 0) {
      throw new RangeError('transaction: database.times must be a whole number of 0 or more');
    }
    const startedAt = ctx.now();
    for (let retried = 0; ; retried += 1) {
      const ending = await runOnce(body, run, ctx.attempt + retried);
      const conflict = ending.kind === 'failure' && isConflict(ending.error);
      const again = conflict && cleanup.failed === undefined && retried < extraTries;
      if (!again) return finish(ending);
      const wait = database.policy({
        attempt: retried + 1,
        elapsed: Math.max(0, ctx.now() - startedAt),
        startedAt,
        error: ending.error,
        random: ctx.random,
      });
      if (wait === undefined) return finish(ending);
      if (!Number.isFinite(wait) || wait < 0) {
        throw new RangeError(
          'transaction: database.policy must return milliseconds of 0 or more, or undefined',
        );
      }
      await ctx.sleep(Math.ceil(wait));
    }
  });
}
```

## The Drizzle module

```ts reference
import { op, resource } from '@better-effect/core';
import type { Idempotent, Op } from '@better-effect/core';
import { Deadlock, SerializationFailure, toDatabaseFailure } from './sql-failures.ts';
import type { DatabaseFailure } from './sql-failures.ts';
import { database } from '../src/policies.ts';

const TRANSACTION: unique symbol = Symbol.for('better-effect/airlocks/transaction');
const empty = op('transactionCleanup')(async () => undefined);

type Caught = { readonly error: unknown } | undefined;
type Ending<A, E> =
  | { readonly kind: 'ok'; readonly value: A }
  | { readonly kind: 'failure'; readonly error: E }
  | { readonly kind: 'threw'; readonly thrown: unknown };

/** What an outer transaction and its savepoints share; a failed savepoint cleanup breaks it. */
interface TransactionRoot {
  broken: Caught;
}

interface TransactionState {
  ended: boolean;
  readonly parent: TransactionState | undefined;
  readonly root: TransactionRoot;
}

interface TransactionRun<R extends { readonly db: object }> {
  readonly deps: R;
  readonly db: R['db'];
  readonly signal: AbortSignal;
  readonly cleanup: { failed: Caught };
}

function isState(value: unknown): value is TransactionState {
  return typeof value === 'object' && value !== null && 'ended' in value && 'root' in value;
}

function stateOf(db: object): TransactionState | undefined {
  const state: unknown = Reflect.get(db, TRANSACTION);
  return isState(state) ? state : undefined;
}

function hasEnded(state: TransactionState | undefined): boolean {
  return state !== undefined && (state.ended || hasEnded(state.parent));
}

function endedError(): Error {
  return new Error(
    'This transaction has already ended; start a new transaction instead of using its handle.',
  );
}

/** A view of the handle that refuses every member once its transaction has ended. */
function guarded<Db extends object>(db: Db, state: TransactionState): Db {
  return new Proxy(db, {
    get(target, key): unknown {
      if (key === TRANSACTION) return state;
      if (hasEnded(state) && key !== 'then' && typeof key !== 'symbol') throw endedError();
      const member: unknown = Reflect.get(target, key, target);
      if (typeof member !== 'function') return member;
      return new Proxy(member, {
        apply: (method, _self, args: unknown[]): unknown => Reflect.apply(method, target, args),
      });
    },
  });
}

function isConflict(failure: unknown): boolean {
  return failure instanceof Deadlock || failure instanceof SerializationFailure;
}

async function endingOf<A, E, R>(
  body: Op<A, E, R>,
  deps: R,
  signal: AbortSignal,
  attempt: number,
): Promise<Ending<A, E>> {
  try {
    const result = await body(deps, { signal, attempt });
    if (result.kind === 'failure') return { kind: 'failure', error: result.error };
    if (result.kind === 'defect') return { kind: 'threw', thrown: result.defect };
    if (result.kind === 'aborted') return { kind: 'threw', thrown: result.reason };
    if (signal.aborted) return { kind: 'threw', thrown: signal.reason };
    return { kind: 'ok', value: result.value };
  } catch (thrown) {
    return { kind: 'threw', thrown };
  }
}

/** A value of a broken transaction becomes the cleanup error that broke it. */
function unlessBroken<A, E>(ending: Ending<A, E>, root: TransactionRoot): Ending<A, E> {
  if (ending.kind !== 'ok' || root.broken === undefined) return ending;
  return { kind: 'threw', thrown: root.broken.error };
}

/** Runs the body once: a deadlock comes back as a failure, so the body needs no mark. */
export interface TransactionWithoutRetry {
  readonly retryOnError: false;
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
  ? [synchronousDriverHasNoAsyncTransactions: never, useAnAsyncDriver: never]
  : [];

/** True for the handle of an open transaction: only its owner runs the whole body again. */
function isTransactionHandle(db: object): boolean {
  return typeof Reflect.get(db, 'rollback') === 'function';
}

/** The Drizzle entity kinds of a class and of every class that it extends. */
function kindsOf(type: unknown): readonly unknown[] {
  if (typeof type !== 'function') return [];
  const kind: unknown = Reflect.get(type, Symbol.for('drizzle:entityKind'));
  return [kind, ...kindsOf(Object.getPrototypeOf(type))];
}

function refuseDriver(db: object): void {
  const kinds = kindsOf(Reflect.get(db, 'constructor'));
  const kind = ['D1Database', 'NeonHttpDatabase'].find((name) => kinds.includes(name));
  if (kind === undefined) return;
  throw new Error(
    `transaction: the Drizzle driver "${kind}" has no interactive transactions; use query(...) with batch instead.`,
  );
}

/** Rejects at once when the signal aborts while the call still waits for a connection. */
async function raceAbort<T>(
  call: Promise<T>,
  signal: AbortSignal,
  started: () => boolean,
): Promise<T> {
  let stop = (): void => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => {
      if (!started()) reject(signal.reason);
    };
  });
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    return await Promise.race([call, aborted]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

interface Place {
  readonly parent: TransactionState | undefined;
  readonly raced: boolean;
}

interface Progress<A, E> {
  started: boolean;
  outlived: boolean;
  ending: Ending<A, E> | undefined;
}

function thrownBy(ending: Exclude<Ending<unknown, unknown>, { readonly kind: 'ok' }>): unknown {
  return ending.kind === 'failure' ? ending.error : ending.thrown;
}

/** Runs one transaction call of Drizzle: a whole transaction, or a savepoint of the parent. */
async function runCall<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R>,
  run: TransactionRun<R>,
  attempt: number,
  { parent, raced }: Place,
): Promise<Ending<A, E | DatabaseFailure>> {
  const { cleanup, db, signal } = run;
  const root: TransactionRoot = parent?.root ?? { broken: undefined };
  const seen: Progress<A, E> = { started: false, outlived: false, ending: undefined };
  const work = async (handle: R['db']): Promise<Ending<A, E>> => {
    if (signal.aborted) throw signal.reason;
    seen.started = true;
    const state: TransactionState = { ended: false, parent, root };
    const deps = { ...run.deps, db: guarded<R['db']>(handle, state) };
    const own = await endingOf(body, deps, signal, attempt);
    state.ended = true;
    seen.outlived = hasEnded(parent);
    let ending: Ending<A, E> = parent === undefined ? unlessBroken(own, root) : own;
    if (seen.outlived) ending = { kind: 'threw', thrown: endedError() };
    seen.ending = ending;
    if (ending.kind === 'ok') return ending;
    throw thrownBy(ending);
  };
  try {
    const call = db.transaction(work);
    return await (raced ? raceAbort(call, signal, () => seen.started) : call);
  } catch (cause) {
    const { ending, outlived } = seen;
    if (ending === undefined) {
      if (signal.aborted) return { kind: 'threw', thrown: signal.reason };
      return { kind: 'failure', error: toDatabaseFailure(cause) };
    }
    const rethrown = ending.kind !== 'ok' && Object.is(cause, thrownBy(ending));
    if (outlived || rethrown) return ending;
    if (ending.kind === 'ok' && parent === undefined) {
      return { kind: 'failure', error: toDatabaseFailure(cause, { commitSent: true }) };
    }
    cleanup.failed ??= { error: cause };
    if (parent !== undefined) root.broken ??= cleanup.failed;
    return ending;
  }
}

/** Runs one body in one Drizzle transaction, or in a savepoint when it is nested. */
export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R> & Idempotent,
  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>
): NoInfer<Op<A, E | DatabaseFailure, R>>;
/** Runs one body once in one Drizzle transaction, or in a savepoint when it is nested. */
export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R>,
  options: TransactionWithoutRetry,
  ...synchronousDriverHasNoAsyncTransactions: TransactionAdmission<R['db']>
): NoInfer<Op<A, E | DatabaseFailure, R>>;
export function transaction<A, E, R extends { readonly db: DrizzleDatabase<R['db']> }>(
  body: Op<A, E, R> & Partial<Idempotent>,
  ...[options]: readonly TransactionWithoutRetry[]
): NoInfer<Op<A, E | DatabaseFailure, R>> {
  return op<{ deps: R; errors: E | DatabaseFailure }>('transaction')(async (ctx) => {
    const cleanup: { failed: Caught } = { failed: undefined };
    const raise = (): void => {
      if (cleanup.failed !== undefined) throw cleanup.failed.error;
    };
    await using _cleanup = await ctx.use(resource(empty, raise, { releaseDeadline: Infinity }));
    const finish = (ending: Ending<A, E | DatabaseFailure>): A => {
      if (ending.kind === 'ok') return ending.value;
      if (ending.kind === 'failure') return ctx.fail(ending.error);
      throw ending.thrown;
    };
    const { db } = ctx.deps;
    const run: TransactionRun<R> = { deps: ctx.deps, db, signal: ctx.signal, cleanup };
    const state = stateOf(db);
    if (state !== undefined) {
      if (hasEnded(state)) throw endedError();
      return finish(await runCall(body, run, ctx.attempt, { parent: state, raced: false }));
    }
    refuseDriver(db);
    const openedByApp = isTransactionHandle(db);
    const place = { parent: undefined, raced: !openedByApp };
    const mayRetry = options?.retryOnError !== false && body.idempotent === true;
    const extraTries = mayRetry && !openedByApp ? database.times : 0;
    if (!Number.isSafeInteger(extraTries) || extraTries < 0) {
      throw new RangeError('transaction: database.times must be a whole number of 0 or more');
    }
    const startedAt = ctx.now();
    for (let retried = 0; ; retried += 1) {
      const ending = await runCall(body, run, ctx.attempt + retried, place);
      const conflict = ending.kind === 'failure' && isConflict(ending.error);
      const again = conflict && cleanup.failed === undefined && retried < extraTries;
      if (!again) return finish(ending);
      const wait = database.policy({
        attempt: retried + 1,
        elapsed: Math.max(0, ctx.now() - startedAt),
        startedAt,
        error: ending.error,
        random: ctx.random,
      });
      if (wait === undefined) return finish(ending);
      if (!Number.isFinite(wait) || wait < 0) {
        throw new RangeError(
          'transaction: database.policy must return milliseconds of 0 or more, or undefined',
        );
      }
      await ctx.sleep(Math.ceil(wait));
    }
  });
}
```

## Savepoints

A `transaction` inside the body of another one is a savepoint on the same connection. When the nested body ends badly, only its own work is undone. The outer body can recover from that and still commit. Here the audit entry is refused, and the account stays:

```ts reference
import { idempotent, op, settle } from '@better-effect/core';
import { transaction } from '../airlocks/kysely.ts';
import type { KyselyDatabase } from '../airlocks/kysely.ts';
import { pg } from '../airlocks/pg.ts';
import type { DatabaseFailure } from '../airlocks/sql-failures.ts';

export interface SignUpDb extends KyselyDatabase<SignUpDb> {
  query(statement: string): Promise<void>;
}

interface SignUpSpec {
  readonly errors: DatabaseFailure;
  readonly deps: { readonly db: SignUpDb };
}

interface AuditSpec {
  readonly errors: DatabaseFailure | 'audit refused';
  readonly deps: { readonly db: SignUpDb };
}

const writeAudit = (author: string) =>
  op<AuditSpec>('writeAudit')(async (ctx) => {
    await ctx.use(pg(() => ctx.deps.db.query('insert into audit default values')));
    if (author === '') return ctx.fail('audit refused');
    return author;
  });

export const signUp = transaction(
  idempotent(
    op<SignUpSpec>('signUp')(async (ctx) => {
      await ctx.use(pg(() => ctx.deps.db.query('insert into account default values')));
      const audit = await ctx.use(settle(transaction(idempotent(writeAudit('')))));
      return audit.kind === 'ok' ? 'signed up' : 'signed up without an audit entry';
    }),
  ),
);
```

- When the database refuses the savepoint, the nested call returns a `DatabaseFailure`, and its body does not run.
- On a Kysely driver with no savepoints, the nested call is a defect. The outer transaction can still commit.
- SQL Server has savepoints and no release. The Kysely file skips the release there.
- The Kysely file refuses a transaction that the app started itself. Call `transaction` on the database. A handle made with `withSchema` or `withPlugin` inside the body is refused in the same way (#4141).
- Await nested calls one after the other. Calls that run at the same time are not put in order yet (#3178).

## Ended handles

The `db` of a body works only until its transaction ends. After that, each member of the handle throws an error that says that the transaction has already ended, and nothing reaches the connection. The handle of a savepoint ends with its savepoint, and the outer handle still works. A nested call that is still running when the outer transaction ends is a defect.

The check is at the access of a member. A Drizzle query that was built before the end and awaited after it is not refused yet (#3178). Drizzle also sends its own savepoint command for a nested call that ends too late (#4141).

## When a rollback fails

When ROLLBACK, a savepoint cleanup or the release of a Kysely connection fails, the state of the connection is not known. The result is a defect, and there is no retry. `defect` is the cleanup error. `errors` holds the ending that came before it:

- `result.kind === 'defect'`, and `result.defect` is the error of ROLLBACK.
- `result.errors` contains the typed failure, the thrown value or the abort reason of the body. For Kysely it contains the failure of COMMIT when COMMIT and then ROLLBACK failed, so look for `CommitOutcomeUnknown` there too.

When the cleanup of a savepoint fails, the outer transaction rolls back and is a defect too, even if its body recovers.

## Aborting while the pool is busy

An abort during the wait for a connection ends the run as `aborted` at once, and the body does not run. Kysely gets the signal and leaves the queue. Drizzle takes no signal: when the connection arrives later, the file rolls the empty transaction back, and the connection returns to the pool.

## Drivers without transactions

Drizzle on D1 or Neon HTTP has no interactive transaction. `transaction` is a defect that names the driver, and nothing is sent. Use a batch there. A synchronous SQLite driver is a compile error.

## Retry

`transaction` retries two failures: `Deadlock` and `SerializationFailure`. The database rolled the transaction back, so the whole body runs again from its first statement, in a new transaction. The count and the wait come from the `database` entry of `src/policies.ts`, which is your file. Its default values are an example that you can edit: at most 3 extra tries, and a random wait before each one, up to 100, 200 and 400 milliseconds. A count or a wait that `airlock` refuses ends the run as a defect. When the last try fails too, its typed failure comes back. An abort during a wait ends the run, and no new transaction opens.

- Mark the body: `transaction(idempotent(body))`. A body without the mark compiles only with the retry off.
- Turn the retry off when the body is not safe to repeat: `transaction(body, { retryOnError: false })`. The body runs once and needs no mark, and a deadlock comes back as `Deadlock`. The option also wins over the mark.
- Do only database work in the body. A rollback does not take back an e-mail or an API call, so a retry sends it again. Do that work after the transaction.
- A nested transaction does not retry. It leaves the retry to the outer transaction, which runs again as a whole when `transaction` opened it. When the app opened the outer Drizzle transaction itself, the body runs once, and the app decides what to do with the failure. Kysely refuses that call.
- The option of a nested call covers only that call. When a marked outer body runs again, the nested body runs again with it.
- Do not wrap the result in `retry` for the same two failures. The tries multiply.

## CommitOutcomeUnknown

When the connection fails after COMMIT was sent, the result is `CommitOutcomeUnknown`. Check whether the commit landed before a retry. Use an idempotency key, or read the row back.

```ts reference
import { idempotent, op, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { pg } from '../airlocks/pg.ts';
import { transaction } from '../airlocks/kysely.ts';
import type { KyselyDatabase } from '../airlocks/kysely.ts';
import type { DatabaseFailure } from '../airlocks/sql-failures.ts';

export interface OrderDb extends KyselyDatabase<OrderDb> {
  insertOrder(key: string): Promise<void>;
  findOrder(key: string): Promise<boolean>;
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
