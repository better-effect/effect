# Conversion bundle C29-effect-sql-01 (effect/sql (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/sql/Migrator.md -->

# packages/effect/sql/Migrator → better-effect

Upstream purpose: A migration runner. It makes sure a bookkeeping table exists (per dialect), takes a lock so concurrent runners do not collide, loads the available migrations from a loader, checks for duplicate ids, runs every migration newer than the latest recorded one inside a transaction, records it, and can dump the resulting schema to a file. Loaders are provided for bundler glob records, Babel-style glob records and plain records of migration effects.

Module disposition: tooling → a migration tool run at deploy time: `npx drizzle-kit migrate` (Drizzle), `new Migrator({ db, provider }).migrateToLatest()` in a small script (Kysely), or `npx node-pg-migrate up`; no `@better-effect/*` migrator

Package fate: see package summary (`sql/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MigratorOptions` | interface | `tooling` | `new Migrator({ db, provider, migrationTableName: 'migrations' })` (Kysely); `migrate(db, { migrationsFolder: './drizzle', migrationsTable: 'migrations' })` (Drizzle) | Loader → `provider` / `migrationsFolder`; table name → the same-named option. Upstream's schema-dump directory has no option here: see `make` |
| `Loader` | type | `tooling` | `const provider: MigrationProvider = { getMigrations: async () => migrations }` (Kysely) | A loader is an object with one async method returning `Record<string, Migration>`; names sort lexicographically, so prefix them (`0001_init`, or a timestamp) |
| `ResolvedMigration` | type | `tooling` | `'0001_init': { up: async (db) => { await db.schema.createTable('users').addColumn('id', 'uuid', (c) => c.primaryKey()).execute() }, down: async (db) => { await db.schema.dropTable('users').execute() } }` | Upstream: `[id, name, load]` tuple whose loaded value is an effect needing the SQL client. Here: a named `{ up, down? }` pair receiving `db`; with drizzle-kit, a generated `.sql` file |
| `Migration` | interface | `tooling` | `const applied = (await migrator.getMigrations()).filter((m) => m.executedAt !== undefined)` | Kysely `MigrationInfo { name, migration, executedAt? }` is the recorded-migration metadata; with drizzle-kit, read its migrations table |
| `MigrationError` | class | `core` | `class MigrationFailed extends NamedError('MigrationFailed')<{ name?: string; cause: unknown }> {}`, raised from the result: `const { error, results } = await migrator.migrateToLatest(); if (error) return fail(new MigrationFailed({ name: results?.find((r) => r.status === 'Error')?.migrationName, cause: error }))` | Kysely reports failure as a value (`MigrationResultSet`), which maps directly onto `fail`. Upstream's five kinds (bad state, import error, failed, duplicates, locked) are the tool's own messages in `cause`. Only needed when a script wraps the tool in an op; a CLI just exits non-zero |
| `make` | const | `tooling` | `npx drizzle-kit migrate`; or a script: `runMain(op<{ errors: MigrationFailed; deps: { db: Kysely<DB> } }>('main')(async ({ deps, fail }) => { const { error } = await new Migrator({ db: deps.db, provider }).migrateToLatest(); if (error) return fail(new MigrationFailed({ cause: error })); }), deps)` | Schema changes are a deploy step, not something the app does on boot (C16 stance). Locking against concurrent runners is the tool's (Kysely lock table, node-pg-migrate advisory lock). Schema dump: `pg_dump --schema-only` in the same deploy step, or `npx drizzle-kit pull`. `runMain` is from the process-main recipe (`airlocks/main.ts`) (accepted from pages) |
| `fromGlob` | const | `tooling` | `const provider: MigrationProvider = { getMigrations: async () => Object.fromEntries(await Promise.all(Object.entries(import.meta.glob<Migration>('./migrations/*.ts')).map(async ([file, load]) => [file, await load()] as const))) }` | `import.meta.glob` is a bundler feature (Vite); the record of lazy imports becomes the provider's return value. Needed where there is no file system to read at runtime (Workers, browsers with SQLite-WASM) |
| `fromBabelGlob` | const | `tooling` | `import * as m0001 from './migrations/0001_init.ts'; import * as m0002 from './migrations/0002_teams.ts'; const provider: MigrationProvider = { getMigrations: async () => ({ '0001_init': m0001, '0002_teams': m0002 }) }` | For bundlers without lazy globs (React Native / Metro): static imports in one index file. Verbose, explicit, and it cannot miss a file silently |
| `fromRecord` | const | `tooling` | `const provider: MigrationProvider = { getMigrations: async () => ({ '0001_init': { up: async (db) => { … } } }) }` | Inline migrations, handy for tests against an in-memory SQLite: `new Migrator({ db, provider }).migrateToLatest()` in a test setup |

## You already have this

A migration runner inside the effect system, so that `CREATE TABLE` can have a requirements channel.

**Already in `@better-effect/core`** (`core`, 1)

- `Migrator.MigrationError` → `class MigrationFailed extends NamedError('MigrationFailed')<{ name?: string; cause: unknown }> {}`, raised from the result: `const { error, results } = await migrator.migrateToLatest(); if (error) return fail(new MigrationFailed({ name: results?.find((r) => r.status === 'Error')?.migrationName, cause: error }))`

**Tooling** (`tooling`, 8)

- `Migrator.MigratorOptions` → `new Migrator({ db, provider, migrationTableName: 'migrations' })` (Kysely); `migrate(db, { migrationsFolder: './drizzle', migrationsTable: 'migrations' })` (Drizzle)
- `Migrator.Loader` → `const provider: MigrationProvider = { getMigrations: async () => migrations }` (Kysely)
- `Migrator.ResolvedMigration` → `'0001_init': { up: async (db) => { await db.schema.createTable('users').addColumn('id', 'uuid', (c) => c.primaryKey()).execute() }, down: async (db) => { await db.schema.dropTable('users').execute() } }`
- `Migrator.Migration` → `const applied = (await migrator.getMigrations()).filter((m) => m.executedAt !== undefined)`
- `Migrator.make` → `npx drizzle-kit migrate`; or a script: `runMain(op<{ errors: MigrationFailed; deps: { db: Kysely<DB> } }>('main')(async ({ deps, fail }) => { const { error } = await new Migrator({ db: deps.db, provider }).migrateToLatest(); if (error) return fail(new MigrationFailed({ cause: error })); }), deps)`
- `Migrator.fromGlob` → `const provider: MigrationProvider = { getMigrations: async () => Object.fromEntries(await Promise.all(Object.entries(import.meta.glob<Migration>('./migrations/*.ts')).map(async ([file, load]) => [file, await load()] as const))) }`
- `Migrator.fromBabelGlob` → `import * as m0001 from './migrations/0001_init.ts'; import * as m0002 from './migrations/0002_teams.ts'; const provider: MigrationProvider = { getMigrations: async () => ({ '0001_init': m0001, '0002_teams': m0002 }) }`
- `Migrator.fromRecord` → `const provider: MigrationProvider = { getMigrations: async () => ({ '0001_init': { up: async (db) => { … } } }) }`

### Recipe: a migrate script (Kysely), run by the deploy pipeline

```ts reference
// scripts/migrate.ts: `node scripts/migrate.ts` (Node type stripping, no build)
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FileMigrationProvider, Kysely, Migrator, PostgresDialect } from 'kysely';
import { Pool } from 'pg';

const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: process.env.DATABASE_URL }) }) });
const provider = new FileMigrationProvider({ fs, path, migrationFolder: path.join(import.meta.dirname, '../migrations') });
const { error, results } = await new Migrator({ db, provider }).migrateToLatest();
for (const r of results ?? []) console.log(r.status, r.migrationName);
await db.destroy();
if (error) { console.error(error); process.exitCode = 1; }
```

Nothing in this script needs an op: it is a short top-level program. Wrap it in `runMain` only if it shares deps and failure handling with the rest of the app.

## Use these instead

- [drizzle-kit](https://www.npmjs.com/package/drizzle-kit): migration CLI for Drizzle: `generate` SQL files from table changes, `migrate` to apply them. Fits because: migrations become a deploy step run by a CLI, not app code; plain SQL files you can read in review; MIT.
- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [node-pg-migrate](https://www.npmjs.com/package/node-pg-migrate): PostgreSQL migration runner with a CLI and an advisory lock. Fits because: DDL stays a deploy step (`npx node-pg-migrate up`), independent of the query builder; MIT.

## Notes and gaps

- Schema changes are a deploy step, not something the app does on boot (C16 stance). The app assumes the schema is there; a readiness check may compare the latest applied migration with the expected one.
- Upstream runs only migrations with an id greater than the latest recorded id and rejects duplicate ids. Kysely's migrator has the same ordering rule by name (and an `allowUnorderedMigrations` escape hatch); drizzle-kit tracks applied files by hash in its table.
- Tests: run the same migrations against a throwaway database in test setup (`migrateToLatest()` on in-memory SQLite or PGlite); there is no better-effect-specific helper.
- Other valid picks, verified: `umzug` (framework-neutral runner), `kysely-ctl` (CLI for Kysely migrations and seeds).
- No open question here: migrations were already settled as a deploy-time tool in C16; this module follows it.

---
<!-- file: api/packages/effect/sql/MigratorFileSystem.md -->

# packages/effect/sql/MigratorFileSystem → better-effect

Upstream purpose: A migration loader that reads a directory: it lists the files, keeps those named `<number>_<name>` with a JavaScript or TypeScript extension, sorts them by number and imports each one lazily through a file URL. Kept outside the barrel because one bundler rejects its non-literal dynamic import.

Module disposition: tooling → the migration tool's own directory reader: Kysely `new FileMigrationProvider({ fs, path, migrationFolder })`, or drizzle-kit's `migrationsFolder`

Package fate: see package summary (`sql/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `fromFileSystem` | const | `tooling` | `new FileMigrationProvider({ fs: (await import('node:fs')).promises, path: await import('node:path'), migrationFolder: path.join(import.meta.dirname, 'migrations') })`; by hand: `(await fs.readdir(dir)).filter((f) => /^\d+_.+\.(js\|ts\|mjs\|mts)$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => import(pathToFileURL(path.join(dir, f)).href))` | Uses `node:fs` and `node:path` directly (C09 "Files, paths and terminals: use the runtime"); `pathToFileURL` matters on Windows, where a bare absolute path is not a valid import specifier. Kysely sorts by file name, so zero-pad the number |

## You already have this

Read a folder, sort by number, import each file. Every migration tool ships this; some even document it.

**Tooling** (`tooling`, 1)

- `MigratorFileSystem.fromFileSystem` → `new FileMigrationProvider({ fs: (await import('node:fs')).promises, path: await import('node:path'), migrationFolder: path.join(import.meta.dirname, 'migrations') })`; by hand: `(await fs.readdir(dir)).filter((f) => /^\d+_.+\.(js|ts|mjs|mts)$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => import(pathToFileURL(path.join(dir, f)).href))`

## Use these instead

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [drizzle-kit](https://www.npmjs.com/package/drizzle-kit): migration CLI for Drizzle: `generate` SQL files from table changes, `migrate` to apply them. Fits because: migrations become a deploy step run by a CLI, not app code; plain SQL files you can read in review; MIT.
- [umzug](https://www.npmjs.com/package/umzug): framework-neutral migration runner: glob of files, pluggable storage, programmatic API. Fits because: migrations are plain async functions `({ context }) => …`; works with any driver; MIT.

## Notes and gaps

- See `sql/Migrator` for the runner and the deploy-step stance. This loader needs a file system at runtime; on Workers or in a bundle use the glob or static-import providers shown there.
- A read failure of the directory is the tool's error (`MigrationResultSet.error` in Kysely) and ends up as `MigrationFailed.cause` if the script is an op.

---
<!-- file: api/packages/effect/sql/SqlClient.md -->

# packages/effect/sql/SqlClient → better-effect

Upstream purpose: The SQL client service. A client is a tagged-template statement constructor plus operations: run an effect in a transaction (nested calls become savepoints, interruption rolls back), register callbacks that run only after the outermost commit, run several statements on one connection as a batch, reserve a connection, switch name transforms off, and re-run a query whenever given reactivity keys are invalidated. The module also holds the factory drivers use to build a client, the transaction machinery behind it, a helper for single-connection SQLite drivers, and context flags for safe 64-bit integers and for the statement that opens a transaction.

Module disposition: out-of-scope (recipe: airlocks/sql.ts; Q-P3-18 open: disposition word) → `deps: { db: Kysely<DB> }` (or a Drizzle `db`) built once in `wire`; transactions through the SQL recipe (`airlocks/sql.ts`) `transaction(body)` (specified in the recipe spec; whether recipes ship at all is ⚑ D-14, open), which passes the transaction as the `db` dep

Package fate: see package summary (`sql/index`)

## Members of `SqlClient` (client interface members; no separate inventory ids, recorded on the module row as `members`)

| Member | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| `withTransaction` | `out-of-scope` | `await use(transaction(body))` from the SQL recipe (`airlocks/sql.ts`) (S-sql-01) | The same helper as `makeWithTransaction`; nested calls become savepoints; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `afterCommit` | `not-needed` | code after the awaited `transaction(body)` result runs only after the outermost commit (S-sql-13) | No callback registry: the commit is a line of code you wait for |
| `batch` | `out-of-scope` | Drizzle: `db.batch([...])` inside `query((db) => …)`; Kysely: the statements in one `transaction(body)` | One round trip where the driver offers it, a transaction elsewhere; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `reactive` | `open` | Q-C26-03 (⚑ D-27, user-owned): re-run a query when keys are invalidated is a UI-state concern; not decided | Left open: depends on the user-owned D-27 (UI state) |
| `reserve` | `out-of-scope` | Kysely: `db.connection().execute(async (conn) => …, { signal })`; Drizzle: a transaction or the driver's pool client | One connection for several statements; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `name transforms off` | `out-of-scope` | Kysely: build the client without the plugin (`withoutPlugins()`); Drizzle: leave `casing` unset | The transform is a builder option, not a client switch; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Base` | interface | `out-of-scope` | `type Db = Kysely<DB>` (Drizzle: `type Db = NodePgDatabase<typeof schema>`), used as `deps: { db: Db }` | The client surface is the query builder instance. Member by member in the notes below; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `SqlClient` | interface | `out-of-scope` | `const loadUser = (id: string) => op<{ errors: DbError; deps: { db: Kysely<DB> } }>('loadUser')(async ({ deps, use }) => use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))))` | With the recipe (assumed, Q-C29-01): `use(query((db, signal) => db.selectFrom('users')…executeTakeFirst({ signal })))`. `signal` is forwarded (CC-02); recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `SqlClient` | const | `not-needed` | `deps: { db: Kysely<DB> }` in the op spec; `wire({ db: () => new Kysely<DB>({ dialect: new PostgresDialect({ pool }) }) })` at the composition root | No service tag: a dep is addressed by name (CC-03, ST-09). Two databases are two names: `{ db, analytics }` |
| `SqlClient` | namespace | `out-of-scope` | `new Kysely<DB>({ dialect: new PostgresDialect({ pool }), plugins: [new CamelCasePlugin()] })`; Drizzle: `drizzle(pool, { schema, casing: 'snake_case' })` | The namespace holds the client factory's option type (acquirers, compiler, transaction statements, savepoint spelling). Those are the dialect's internals; you choose a dialect instead |
| `make` | const | `out-of-scope` | `const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString }) }) })`; released in `wire` dispose: `await db.destroy()` | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us |
| `makeSqliteAcquirers` | const | `out-of-scope` | `new Kysely<DB>({ dialect: new SqliteDialect({ database: new Database('app.db') }) })` with `better-sqlite3` | Upstream serialises access to a single SQLite connection with a semaphore and quarantines it after a failed commit. The builder's SQLite dialect already queues callers on its one connection; with a synchronous driver there is no interleaving to guard |
| `activeTransactionConnection` | const | `not-needed` | Use `trx` only inside the callback that received it: `await db.transaction().execute(async (trx) => { await trx.insertInto('audit').values(row).execute() })` | Upstream needs a runtime check because the transaction is ambient and can outlive its scope in a forked fiber. A lexical `trx` makes the mistake visible; the builder throws if a finished transaction is used |
| `makeWithTransaction` | const | `out-of-scope` | `await use(transaction(body))` from the SQL recipe (`airlocks/sql.ts`) (S-sql-01, ⚑ D-57; whether the recipes ship at all is ⚑ D-14, open); without a recipe: `await db.transaction().execute(async (trx) => unwrap(await run(body, { ...deps, db: trx })))` | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us. What users need from it (begin / savepoint / commit / rollback with cleanup on abort) is the recipe helper `transaction(body)`, which wraps the builder's `transaction()`; recipe below; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `TransactionConnection` | interface | `not-needed` | `{ ...deps, db: trx }`: the transaction is the `db` dep for everything called inside | No phantom service identifier. "Am I in a transaction?" is answered by which value you were handed |
| `TransactionConnection` | namespace | `not-needed` | `type Tx = Transaction<DB>` from `kysely` (it extends `Kysely<DB>`, so every op that wants `db` accepts it) | Upstream stores a `[connection, depth]` pair; depth is the builder's business. Kysely controlled transactions name savepoints explicitly: `await trx.savepoint('step').execute()` |
| `TransactionConnection` | const | `not-needed` | Nothing to create: two databases are two dep names, each with its own `trx`: `{ ...deps, db: trx }` vs `{ ...deps, analytics: trx2 }` | Upstream mints one tag per client so that two clients do not share an ambient transaction. Named deps cannot collide |
| `SafeIntegers` | const | `not-needed` | A driver option set once at construction: `new Database('app.db').defaultSafeIntegers(true)` (better-sqlite3); `types.setTypeParser(20, BigInt)` (pg `int8`); `createPool({ supportBigNumbers: true, bigNumberStrings: true })` (mysql2) | A context flag read by drivers becomes the driver's own setting. Decode what arrives with `z.bigint()` so a silent `number` cannot slip through |
| `BeginTransaction` | const | `out-of-scope` | `await use(transaction(body, { isolation: 'serializable' }))` (recipe helper, ⚑ D-57); without the recipe: `db.transaction().setIsolationLevel('serializable').execute(fn)` (Kysely); `db.transaction(fn, { isolationLevel: 'serializable' })` (Drizzle pg); `db.transaction(fn, { behavior: 'immediate' })` (Drizzle SQLite) | Upstream overrides the raw `BEGIN` text through a context reference. The recipes expose it as the typed `isolation` option of `transaction(body, { isolation })`, the builders as typed options at the call site; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |

## You already have this

The transaction travels in a per-client context service keyed by a counter, so that nobody has to pass `tx` as an argument. We pass `tx` as an argument.

**The query builder does it (behind the SQL recipe)** (`out-of-scope`, recipe (Q-P3-18), 4)

- `SqlClient.Base` → `type Db = Kysely<DB>` (Drizzle: `type Db = NodePgDatabase<typeof schema>`), used as `deps: { db: Db }`
- `SqlClient.SqlClient` (interface) → `const loadUser = (id: string) => op<{ errors: DbError; deps: { db: Kysely<DB> } }>('loadUser')(async ({ deps, use }) => use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))))`
- `SqlClient.makeWithTransaction` → `await use(transaction(body))` from the SQL recipe (`airlocks/sql.ts`) (S-sql-01, ⚑ D-57; whether the recipes ship at all is ⚑ D-14, open); without a recipe: `await db.transaction().execute(async (trx) => unwrap(await run(body, { ...deps, db: trx })))`
- `SqlClient.BeginTransaction` → `await use(transaction(body, { isolation: 'serializable' }))` (recipe helper, ⚑ D-57); without the recipe: `db.transaction().setIsolationLevel('serializable').execute(fn)` (Kysely); `db.transaction(fn, { isolationLevel: 'serializable' })` (Drizzle pg); `db.transaction(fn, { behavior: 'immediate' })` (Drizzle SQLite)

**The concept is gone; write this instead** (`not-needed`, 6)

- `SqlClient.SqlClient` (const) → `deps: { db: Kysely<DB> }` in the op spec; `wire({ db: () => new Kysely<DB>({ dialect: new PostgresDialect({ pool }) }) })` at the composition root
- `SqlClient.activeTransactionConnection` → Use `trx` only inside the callback that received it: `await db.transaction().execute(async (trx) => { await trx.insertInto('audit').values(row).execute() })`
- `SqlClient.TransactionConnection` (interface) → `{ ...deps, db: trx }`: the transaction is the `db` dep for everything called inside
- `SqlClient.TransactionConnection` (namespace) → `type Tx = Transaction<DB>` from `kysely` (it extends `Kysely<DB>`, so every op that wants `db` accepts it)
- `SqlClient.TransactionConnection` (const) → Nothing to create: two databases are two dep names, each with its own `trx`: `{ ...deps, db: trx }` vs `{ ...deps, analytics: trx2 }`
- `SqlClient.SafeIntegers` → A driver option set once at construction: `new Database('app.db').defaultSafeIntegers(true)` (better-sqlite3); `types.setTypeParser(20, BigInt)` (pg `int8`); `createPool({ supportBigNumbers: true, bigNumberStrings: true })` (mysql2)

**Not our product area; write this instead** (`out-of-scope`, 3)

- `SqlClient.SqlClient` (namespace) → `new Kysely<DB>({ dialect: new PostgresDialect({ pool }), plugins: [new CamelCasePlugin()] })`; Drizzle: `drizzle(pool, { schema, casing: 'snake_case' })`
- `SqlClient.make` → `const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString }) }) })`; released in `wire` dispose: `await db.destroy()`
- `SqlClient.makeSqliteAcquirers` → `new Kysely<DB>({ dialect: new SqliteDialect({ database: new Database('app.db') }) })` with `better-sqlite3`

### Recipe: a transaction that respects typed failures

Query builders roll back when the callback throws. An op reports expected failures as values, so the one thing a recipe has to add is "a typed failure also rolls back, and comes out typed". This is what the assumed `transaction(body)` helper does (Q-C29-01), written out by hand for one op:

```ts reference
import { NamedError, op, run, type Op } from '@better-effect/core';
import type { Kysely } from 'kysely';

class DbError extends NamedError('DbError')<{ cause: unknown }> {}
class InsufficientFunds extends NamedError('InsufficientFunds')<{ account: string }> {}
class Rollback<E> extends Error {
  readonly failure: E;
  constructor(failure: E) { super('rollback'); this.failure = failure; }
}

type Deps = { db: Kysely<DB> };
declare const moveMoney: (t: Transfer) => Op<Receipt, InsufficientFunds | DbError, Deps>;

export const transfer = (t: Transfer) =>
  op<{ errors: InsufficientFunds | DbError; deps: Deps }>('transfer')(async ({ deps, signal, fail }) => {
    try {
      return await deps.db.transaction().execute(async (trx) => {
        const result = await run(moveMoney(t), { ...deps, db: trx }, { signal });
        if (result.kind !== 'ok') throw new Rollback(result.error); // typed failure: roll back
        return result.value; //                              ok: commit
      });
    } catch (e) {
      if (e instanceof Rollback) return fail(e.failure as InsufficientFunds | DbError);
      throw e; // defects and aborts: the builder has already rolled back
    }
  });

// "after commit" is the line after the await:
// const receipt = await use(transfer(t)); await use(sendReceipt(receipt));
```

Drizzle is the same shape with `deps.db.transaction(async (tx) => …)`; a nested `tx.transaction(…)` is a savepoint. Kysely spells savepoints on a controlled transaction: `const trx = await db.startTransaction().execute(); const sp = await trx.savepoint('step').execute(); … await sp.rollbackToSavepoint('step').execute(); await trx.commit().execute();`.

## Use these instead

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): typed tables and queries in TypeScript, `db.transaction`, `sql` tag, `db.batch` on HTTP drivers. Fits because: promise API, tables are plain values, nested `tx.transaction` is a savepoint; G2 plans the SQL recipe (`airlocks/sql.ts`); Apache-2.0.
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): synchronous SQLite driver for Node. Fits because: one connection, synchronous calls, so there is nothing to serialise by hand; `defaultSafeIntegers()` covers 64-bit integers; errors carry `code` such as `SQLITE_CONSTRAINT_UNIQUE`; MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Client members (not exports, shown so nothing disappears): the SQL template tag → the builder or its `sql` tag (see `sql/Statement`); `withTransaction(effect)` → `transaction(body)` (assumed, Q-C29-01) or the recipe above; `afterCommit(effect)` → the statement after `await use(transaction(body))`, because the transaction is a lexical block and "after commit" is simply the next line (hook or not: Q-C29-01 b); `batch(statements)` → Drizzle `db.batch([q1, q2])` on libSQL / D1 / Neon HTTP, otherwise a transaction; `reserve` → `db.connection().execute(async (conn) => …)` (Kysely) for session-pinned work (pool: Q-C10-02); `withoutTransforms()` → `db.withoutPlugins()`; `safe` → not needed (no accessor ambiguity to escape from); `driver` → you chose the dialect, so you know it; `reactive(keys, effect)` and `reactiveMailbox(keys, effect)` → Q-C26-03 (keyed invalidation hub vs `topic` composition), today a `topic<string>` (N-C10-02) published after the write plus a re-run loop, or the UI cache's own invalidation.
- Cancellation (CC-02): Kysely 0.29 accepts `{ signal }` on `execute`, `executeTakeFirst` and `stream`; pass the op's `signal`. Drizzle has no per-query signal today; an abort is observed between queries, and a rollback happens when the callback rejects. The `forward-signal` lint rule (`@better-effect/lint`) applies to the Kysely spelling.
- Retrying a whole transaction on serialization failures or deadlocks is `retry(transfer(t), { times: 3, retryOnError: 'SerializationFailure' })` from `@better-effect/schedule`, around the transaction, never inside it. Which failure tags exist depends on Q-C29-02.
- Tests: pass a fake or a real throwaway database as `db`; a transaction-per-test is `await db.transaction().execute(async (trx) => { await run(testOp, { db: trx }); throw new Error('rollback') })` caught by the test helper. No ambient state to reset.
- Open: Q-C29-01 (recipe surface; recorded in `sql/index`). Referenced: Q-C26-03, Q-C10-02.

---
<!-- file: api/packages/effect/sql/SqlConnection.md -->

# packages/effect/sql/SqlConnection → better-effect

Upstream purpose: The contract a database driver implements for upstream's client: execute a compiled statement (prepared or not, as objects, as raw driver output or as value arrays), stream rows, optionally run a batch; plus the types for "acquire a connection in a scope" and "lend a connection for one effect", a service tag for a connection, and the generic row type.

Module disposition: out-of-scope → the driver's own pool and connection (`pg` `Pool`, `mysql2` pool, `better-sqlite3` `Database`) behind the query builder's dialect; better-effect defines no driver contract

Package fate: see package summary (`sql/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Connection` | interface | `out-of-scope` | Use the builder: `await db.selectFrom('users').selectAll().execute({ signal })`. Raw driver access: `const client = await pool.connect(); try { await client.query(text, params) } finally { client.release() }` | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us. Upstream's seven execute variants map to builder calls: rows → `execute()`, raw → `sql`…`.execute(db)` (`QueryResult` with `numAffectedRows`), stream → `.stream()`, value arrays → pg `rowMode: 'array'` |
| `Acquirer` | type | `out-of-scope` | `await db.connection().execute(async (conn) => { await conn.executeQuery(setStatementTimeout); return conn.selectFrom('users').selectAll().execute({ signal }) })` with `` const setStatementTimeout = sql`set statement_timeout = 500`.compile(db) `` | Scoped acquisition is the pool's job (Q-C10-02: rely on driver pools). A pinned connection, when you need one, is a callback; release is automatic on return, throw and abort |
| `Borrower` | type | `out-of-scope` | `await pool.query(text, params)` (pg borrows and returns a connection per call); through the builder every `execute()` does the same | Lend-for-one-call is what a pool's `query` already is |
| `Connection` | const | `not-needed` | `deps: { db: Kysely<DB> }`; for raw driver work `deps: { pool: Pool }` | No service tag (CC-03): a dep addressed by name |
| `Row` | type | `platform` | `type Row = Record<string, unknown>` | Use it only at the untyped edge; `decode(z.array(User))(rows)` turns rows into a real type |

## You already have this

A driver interface for drivers that already have an interface.

**The platform already does it** (`platform`, 1)

- `SqlConnection.Row` → `type Row = Record<string, unknown>`

**The concept is gone; write this instead** (`not-needed`, 1)

- `SqlConnection.Connection` (const) → `deps: { db: Kysely<DB> }`; for raw driver work `deps: { pool: Pool }`

**Not our product area; write this instead** (`out-of-scope`, 3)

- `SqlConnection.Connection` (interface) → Use the builder: `await db.selectFrom('users').selectAll().execute({ signal })`. Raw driver access: `const client = await pool.connect(); try { await client.query(text, params) } finally { client.release() }`
- `SqlConnection.Acquirer` → `await db.connection().execute(async (conn) => { await conn.executeQuery(setStatementTimeout); return conn.selectFrom('users').selectAll().execute({ signal }) })` with `` const setStatementTimeout = sql`set statement_timeout = 500`.compile(db) ``
- `SqlConnection.Borrower` → `await pool.query(text, params)` (pg borrows and returns a connection per call); through the builder every `execute()` does the same

## Use these instead

- [pg](https://www.npmjs.com/package/pg): PostgreSQL driver with a connection pool (`new Pool()`). Fits because: the pool, prepared statements and type parsers are the driver's job (Q-C10-02: rely on driver pools); errors carry the SQLSTATE in `err.code`; MIT.
- [mysql2](https://www.npmjs.com/package/mysql2): MySQL / MariaDB driver with pool and promise API (`mysql2/promise`). Fits because: errors carry `errno` and `sqlState`; big-number handling is a constructor option, not a context flag; MIT.
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): synchronous SQLite driver for Node. Fits because: one connection, synchronous calls, so there is nothing to serialise by hand; `defaultSafeIntegers()` covers 64-bit integers; errors carry `code` such as `SQLITE_CONSTRAINT_UNIQUE`; MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Pooling: no `@better-effect/*` pool is involved. Driver pools (`pg` `Pool`, `mysql2` `createPool`) are created in `wire` and closed in its dispose; whether better-effect offers a generic pool at all is Q-C10-02 (referenced, not re-asked).
- Edge runtimes (C-02): HTTP-based drivers (`@libsql/client`, Neon serverless, D1) have no connection to hold; the builder's dialect hides the difference.
- If a database has no dialect for your builder, write a Kysely dialect (`Dialect`, `Driver`, `DatabaseConnection { executeQuery, streamQuery }`). That is a contribution to the builder's ecosystem, not a better-effect API.

---
<!-- file: api/packages/effect/sql/SqlError.md -->

# packages/effect/sql/SqlError → better-effect

Upstream purpose: The SQL error model. One wrapper error carries a classified reason: connection, authentication, authorization, syntax, unique violation (with the constraint name), other constraint, deadlock, serialization conflict, lock timeout, statement timeout or unknown. Every reason keeps the driver's original cause, an optional message and operation name, and says whether a retry is sensible. The module also has guards, a schema for the reason union, a classifier for native SQLite error codes, and the error a batched resolver raises when a query returns the wrong number of rows.

Module disposition: core → flat `NamedError` failures from `@better-effect/core` declared by the app: `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as the catch-all plus the tags you handle (`UniqueViolation`, `SerializationFailure`, …), produced in the `airlock` mapper from the driver's error code; retryability is a `retry` option, not a property

Package fate: see package summary (`sql/index`)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ConnectionError` | class | `core` | `ConnectionFailed` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (socket errors such as `ECONNREFUSED` / `ECONNRESET`, SQLSTATE class `08`, `57P01`). `ConnectionFailed` means nothing was committed. Upstream has no separate reason for an unknown commit outcome. For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). Authentication failures stay the catch-all `DbError` (⚑ D-57) | Only ordinary connection failures are transient here. Check whether a lost COMMIT landed before repeating work (CC-06). |
| `AuthenticationError` | class | `core` | `toDbFailure(cause)`: authentication failures (SQLSTATE class `28`) arrive as the catch-all `DbError` (not a separate tag, B-toDbFailure-misc02-01); or let it throw as a defect (⚑ D-57) | Bad credentials (SQLSTATE class `28`) are a deployment fault, not something an op recovers from; DL-27 says such things are defects (`run` reports `kind: 'defect'`). Declare a tag only if you really branch on it |
| `AuthorizationError` | class | `core` | no separate tag: `toDbFailure(cause)` gives the catch-all `DbError`; branch on the driver code it keeps: `e.name === 'DbError' && e.code === '42501'` (⚑ D-57) | Useful with row-level security, where "permission denied" is an expected outcome. Otherwise fold it into `DbError` |
| `SqlSyntaxError` | class | `core` | A typed `DbError` (the catch-all): `toDbFailure(cause)` places syntax errors there, they are not defects (⚑ D-57, B-toDbFailure-misc02-01) | Syntax errors that reach the database are typed `DbError` in the recipes (⚑ D-57, B-toDbFailure-misc02-01), not defects; a typed builder makes most of these compile errors anyway |
| `UniqueViolation` | class | `core` | `UniqueViolation` from the SQL recipe (`airlocks/sql.ts`) (`{ constraint?, code?, cause }`), raised by `toDbFailure(cause)` (SQLSTATE `23505`, MySQL `ER_DUP_ENTRY`, SQLite `SQLITE_CONSTRAINT_UNIQUE`) (⚑ D-57) | The one almost every app handles. Usually better as a domain tag at the call site: `recover(insertUser(input), { UniqueViolation: () => fail(new EmailTaken({ email })) })`, or avoid it with `onConflict`. mysql2: `errno === 1062`; SQLite: `code === 'SQLITE_CONSTRAINT_UNIQUE'` |
| `ConstraintError` | class | `core` | `ConstraintViolation` from the SQL recipe (`airlocks/sql.ts`) (foreign key, not null, check, exclusion), raised by `toDbFailure(cause)` (⚑ D-57) | Foreign key, not-null and check violations (SQLSTATE class `23` minus `23505`). Not retryable |
| `DeadlockError` | class | `core` | `Deadlock` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (pg `40P01`, MySQL 1213, SQL Server 1205) (⚑ D-57) | mysql2: `errno === 1213`. Retry the whole transaction: `retry(transfer(t), { times: 3, retryOnError: isTransient })` |
| `SerializationError` | class | `core` | `SerializationFailure` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (SQLSTATE `40001`); retry the whole transaction (⚑ D-57) | The price of `serializable` / `repeatable read`. Retried around the transaction with `@better-effect/schedule` `retry` (default PT-20 jittered backoff) |
| `LockTimeoutError` | class | `core` | `DbTimeout` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (lock timeout, pg `55P03`; one tag for lock and statement timeouts, SQLite busy) (⚑ D-57) | mysql2: `errno === 1205`; SQLite: `SQLITE_BUSY`. Retryable, with a bound (CC-06) |
| `StatementTimeoutError` | class | `core` | `DbTimeout` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (pg `57014`); one tag for lock and statement timeouts (⚑ D-57) | Upstream marks it retryable; CC-06 is stricter: never retry a timed-out non-idempotent statement unless marked idempotent. Client-side deadlines are `timeout(op, ms)` and surface as the bare timeout failure (Q-C08-01) |
| `UnknownError` | class | `core` | `DbError` from the SQL recipe (`airlocks/sql.ts`), the catch-all of `toDbFailure(cause)` (⚑ D-57) | The catch-all from G2 section 4.2. The driver error stays intact in `cause`, so Sentry and logs see the native stack and code |
| `SqlErrorReason` | type | `open` | Q-C29-02 (recommended answer ⚑ D-57: the recipes ship the classifier). Today: `type DbFailure = ConnectionFailed \| CommitOutcomeUnknown \| Deadlock \| SerializationFailure \| DbTimeout \| UniqueViolation \| ConstraintViolation \| DbError` from the SQL recipe (`airlocks/sql.ts`). For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). The other members come from `toDbFailure(cause)`. Syntax and permission errors stay inside `DbError` | A ready-made union only exists if a recipe ships the classifier; failures are a flat union either way (C20 convention), never a wrapper with a reason inside |
| `SqlErrorReason` | const | `open` | Q-C11-09. Today a database failure does not cross a process boundary as itself: map it at the edge, `recover(op, { DbError: () => fail(new ServiceUnavailable()) })` (`DbError` is the catch-all of the recipe tags, `toDbFailure`, ⚑ D-57), and send the public failure | Upstream needs a schema because its errors are serialised over RPC and cluster. Schema-backed `NamedError` for cross-process errors is the already-open Q-C11-09; shipping driver errors to clients is rarely wanted |
| `SqlError` | class | `not-needed` | No wrapper: the op's error set is the flat union itself, `op<{ errors: UniqueViolation \| DbError; deps: { db: Kysely<DB> } }>()` with the eight recipe tags (⚑ D-57 and DL-234) including `ConnectionFailed`, `CommitOutcomeUnknown`, `Deadlock`, `SerializationFailure`, `DbTimeout`, `UniqueViolation`, `ConstraintViolation`, `DbError`. For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). The other members come from `toDbFailure(cause)`. Syntax and permission errors stay inside `DbError`. Handle with `recover(op, { UniqueViolation: … })` | One level instead of wrapper → reason → cause. `message` and `cause` come from the driver error kept in `cause`; `isRetryable` becomes the `retryOnError` option of `retry`, with `isTransient` from the recipes (C20 convention: retryability lives in retry options; ⚑ D-57) |
| `isSqlError` | const | `core` | `e instanceof DbError`, or on a result: `r.kind === 'failure' && r.error.name === 'DbError'` | Usually not needed: `recover` and `settle(op)` (`{ kind: 'failure' }`) narrow by `name` |
| `isSqlErrorReason` | const | `not-needed` | Nothing to check: there is no reason object inside a wrapper; narrow the flat union with `switch (e.name)` | The guard exists upstream only because of the two-level shape |
| `classifySqliteError` | const | `open` | Q-C29-02. Today: `(cause: unknown) => (cause as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE' ? new UniqueViolation({ cause }) : toDbError(cause)` | Upstream reads SQLite string codes and numeric extended codes (`code & 0xff`: 19 constraint, 5/6 busy/locked, 14 cannot open, 23 auth, 3 permission). Whether a recipe carries such tables per driver is the open question |
| `ResultLengthMismatch` | class | `not-needed` | `if (rows.length !== ids.length) throw new Error('expected ' + ids.length + ' rows, got ' + rows.length)` inside the batch loader | A loader that returns the wrong number of answers is a bug in the loader: a defect (DL-27), not a typed failure every caller must declare. Better still, key the rows (`Map` by id) so order and count cannot be wrong; loader contract: Q-C11-02 |

## You already have this

Eleven reason classes, each with an `isRetryable` getter, inside a wrapper whose `cause` is the reason whose `cause` is the cause. The driver said `23505`.

**Already in `@better-effect/core`** (`core`, 12)

- `SqlError.ConnectionError` → `ConnectionFailed` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (socket errors such as `ECONNREFUSED` / `ECONNRESET`, SQLSTATE class `08`, `57P01`). `ConnectionFailed` means nothing was committed. Upstream has no separate reason for an unknown commit outcome. For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). Authentication failures stay the catch-all `DbError` (⚑ D-57)
- `SqlError.AuthenticationError` → `toDbFailure(cause)`: authentication failures (SQLSTATE class `28`) arrive as the catch-all `DbError` (not a separate tag, B-toDbFailure-misc02-01); or let it throw as a defect (⚑ D-57)
- `SqlError.AuthorizationError` → no separate tag: `toDbFailure(cause)` gives the catch-all `DbError`; branch on the driver code it keeps: `e.name === 'DbError' && e.code === '42501'` (⚑ D-57)
- `SqlError.SqlSyntaxError` → A typed `DbError` (the catch-all): `toDbFailure(cause)` places syntax errors there, they are not defects (⚑ D-57, B-toDbFailure-misc02-01)
- `SqlError.UniqueViolation` → `UniqueViolation` from the SQL recipe (`airlocks/sql.ts`) (`{ constraint?, code?, cause }`), raised by `toDbFailure(cause)` (SQLSTATE `23505`, MySQL `ER_DUP_ENTRY`, SQLite `SQLITE_CONSTRAINT_UNIQUE`) (⚑ D-57)
- `SqlError.ConstraintError` → `ConstraintViolation` from the SQL recipe (`airlocks/sql.ts`) (foreign key, not null, check, exclusion), raised by `toDbFailure(cause)` (⚑ D-57)
- `SqlError.DeadlockError` → `Deadlock` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (pg `40P01`, MySQL 1213, SQL Server 1205) (⚑ D-57)
- `SqlError.SerializationError` → `SerializationFailure` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (SQLSTATE `40001`); retry the whole transaction (⚑ D-57)
- `SqlError.LockTimeoutError` → `DbTimeout` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (lock timeout, pg `55P03`; one tag for lock and statement timeouts, SQLite busy) (⚑ D-57)
- `SqlError.StatementTimeoutError` → `DbTimeout` from the SQL recipe (`airlocks/sql.ts`), raised by `toDbFailure(cause)` (pg `57014`); one tag for lock and statement timeouts (⚑ D-57)
- `SqlError.UnknownError` → `DbError` from the SQL recipe (`airlocks/sql.ts`), the catch-all of `toDbFailure(cause)` (⚑ D-57)
- `SqlError.isSqlError` → `e instanceof DbError`, or on a result: `r.kind === 'failure' && r.error.name === 'DbError'`

**The concept is gone; write this instead** (`not-needed`, 3)

- `SqlError.SqlError` → No wrapper: the op's error set is the flat union itself, `op<{ errors: UniqueViolation | DbError; deps: { db: Kysely<DB> } }>()` with the eight recipe tags (⚑ D-57 and DL-234) including `ConnectionFailed`, `CommitOutcomeUnknown`, `Deadlock`, `SerializationFailure`, `DbTimeout`, `UniqueViolation`, `ConstraintViolation`, `DbError`. For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). The other members come from `toDbFailure(cause)`. Syntax and permission errors stay inside `DbError`. Handle with `recover(op, { UniqueViolation: … })`
- `SqlError.isSqlErrorReason` → Nothing to check: there is no reason object inside a wrapper; narrow the flat union with `switch (e.name)`
- `SqlError.ResultLengthMismatch` → `if (rows.length !== ids.length) throw new Error('expected ' + ids.length + ' rows, got ' + rows.length)` inside the batch loader

**Still open; what you write today** (`open`, 3)

- `SqlError.SqlErrorReason` (type) → Q-C29-02 (recommended answer ⚑ D-57: the recipes ship the classifier). Today: `type DbFailure = ConnectionFailed | CommitOutcomeUnknown | Deadlock | SerializationFailure | DbTimeout | UniqueViolation | ConstraintViolation | DbError` from the SQL recipe (`airlocks/sql.ts`). For a connection lost after COMMIT was sent, only the runner reports `CommitOutcomeUnknown` with the raw driver `code`. It is not transient and the runner never retries it (DL-234). The other members come from `toDbFailure(cause)`. Syntax and permission errors stay inside `DbError`
- `SqlError.SqlErrorReason` (const) → Q-C11-09. Today a database failure does not cross a process boundary as itself: map it at the edge, `recover(op, { DbError: () => fail(new ServiceUnavailable()) })` (`DbError` is the catch-all of the recipe tags, `toDbFailure`, ⚑ D-57), and send the public failure
- `SqlError.classifySqliteError` → Q-C29-02. Today: `(cause: unknown) => (cause as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE' ? new UniqueViolation({ cause }) : toDbError(cause)`

### Recipe: mapping driver errors today (PostgreSQL through `pg`)

```ts reference
import { NamedError, airlock, op, recover } from '@better-effect/core';
import { PostgresError } from 'pg-error-enum';

class DbError extends NamedError('DbError')<{ cause: unknown }> {}
class UniqueViolation extends NamedError('UniqueViolation')<{ constraint?: string; cause: unknown }> {}
class SerializationFailure extends NamedError('SerializationFailure')<{ cause: unknown }> {}

// Drizzle wraps driver errors in DrizzleQueryError; the driver error is its `cause`.
const driverError = (e: unknown): { code?: string; constraint?: string } =>
  (e instanceof Error && e.cause && typeof e.cause === 'object' ? e.cause : e) as { code?: string; constraint?: string };

export const toDbFailure = (cause: unknown): UniqueViolation | SerializationFailure | DbError => {
  const d = driverError(cause);
  if (d.code === PostgresError.UNIQUE_VIOLATION) return new UniqueViolation({ constraint: d.constraint, cause });
  if (d.code === PostgresError.T_R_SERIALIZATION_FAILURE) return new SerializationFailure({ cause });
  return new DbError({ cause });
};

const insertUser = (input: UserInsert) =>
  op<{ errors: UniqueViolation | SerializationFailure | DbError; deps: { db: Kysely<DB> } }>('insertUser')(async ({ deps, use }) =>
    use(airlock({ classify: toDbFailure })((signal) => deps.db.insertInto('users').values(input).returningAll().executeTakeFirstOrThrow({ signal }))));
```

Syntax errors and bad credentials are deliberately not in the union: they are defects. If you want them not to be converted into `DbError` by the catch-all, rethrow them in the mapper (`throw cause`).

## Use these instead

- [pg-error-enum](https://www.npmjs.com/package/pg-error-enum): named constants for PostgreSQL SQLSTATE codes (`PostgresError.UNIQUE_VIOLATION`). Fits because: turns `err.code === '23505'` into a readable comparison inside your `airlock` mapper; zero runtime dependencies; MIT.
- [pg](https://www.npmjs.com/package/pg): PostgreSQL driver with a connection pool (`new Pool()`). Fits because: the pool, prepared statements and type parsers are the driver's job (Q-C10-02: rely on driver pools); errors carry the SQLSTATE in `err.code`; MIT.
- [mysql2](https://www.npmjs.com/package/mysql2): MySQL / MariaDB driver with pool and promise API (`mysql2/promise`). Fits because: errors carry `errno` and `sqlState`; big-number handling is a constructor option, not a context flag; MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Shape change: upstream is `SqlError { reason: UniqueViolation { cause } }` and callers match on `error.reason.name`. better-effect failures are a flat union declared per op (CC-01, DL-02); the compiler lists exactly which database outcomes an op can produce.
- Retryability: upstream answers "may I retry?" with a getter on the error (true for connection, deadlock, serialization, lock timeout, statement timeout). In better-effect the caller decides in the retry options: `retry(op, { times: 3, retryOnError: 'SerializationFailure' })`; retries are always bounded (CC-06).
- The enum member name `PostgresError.T_R_SERIALIZATION_FAILURE` follows `pg-error-enum`'s generated names; check the constant you need in its typings (`UNIQUE_VIOLATION = "23505"` was verified). Importing a library's enum is fine; better-effect code itself declares none (C-09).
- Open: Q-C29-02 (open): driver-error classification. Upstream sorts every driver error into eleven reasons (connection, authentication, authorization, syntax, unique violation, other constraint, deadlock, serialization, lock timeout, statement timeout, unknown), each with a retryable flag. Drizzle and Kysely pass driver errors through untouched. Should the SQL recipes ship a classifier, for example `dbFailure(cause)` returning a flat NamedError union (`UniqueViolation | ConstraintViolation | Deadlock | SerializationFailure | LockTimeout | StatementTimeout | DbUnavailable | DbError`) from SQLSTATE (pg), `errno` (mysql2) and `code` (SQLite), or do the docs show the three-line code check in the `airlock` mapper? If shipped: which tags, and one table per driver or one recipe per dialect? Working assumption: no classifier; the app declares the two or three tags it actually handles and maps everything else to `DbError`.
- Referenced: Q-C11-09 (schema-backed `NamedError` across processes), Q-C11-02 (batch loader contract), Q-C08-01 (bare timeout error).

---
<!-- file: api/packages/effect/sql/SqlModel.md -->

# packages/effect/sql/SqlModel → better-effect

Upstream purpose: Generates data access from a schema model (upstream `Model`): a repository with insert, insert-without-result, update, update-without-result, find-by-id and delete for one table, with optional soft delete through a timestamp column and a span per operation; and the same operations as batched request resolvers.

Module disposition: open → Q-C28-01: table-first CRUD written with the query builder (five short ops in a plain object) today; whether the SQL recipe (`airlocks/sql.ts`) ship a `repository(table)` helper or the docs carry a recipe is part of that open question

Package fate: see package summary (`sql/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeRepository` | const | `open` | Q-C28-01. Today: `const users = { insert: (input: UserInsert) => query((db, signal) => db.insertInto('users').values(input).returningAll().executeTakeFirstOrThrow({ signal })), findById, update, remove }`, each an op traced with `traced('users.insert', …)` | Standard Schema cannot enumerate a schema's keys (C18 convention), so a schema-driven generic repository is not implementable validator-neutrally; a table-driven one is, which is why this hangs on Q-C28-01. `query` is the assumed recipe helper (Q-C29-01); without it, `airlock({ classify: toDbError })(…)` |
| `makeResolvers` | const | `package` | `const loadUser = batch(async (ids: readonly string[]) => { const rows = await db.selectFrom('users').selectAll().where('id', 'in', ids).where('deleted_at', 'is', null).execute(); const by = new Map(rows.map((r) => [r.id, r])); return ids.map((id) => (by.has(id) ? ok(by.get(id)!) : err(new NotFound({ id })))); })` | `@better-effect/cache` `batch` over the same queries (see `sql/SqlResolver`). If Q-C28-01 lands on a repository helper, batched variants are an option of it rather than a second factory |

## You already have this

A generic repository generator. The query builder already knows the table; a typed `insert … returning` did not need a factory.

**Provided by a `@better-effect/*` package** (`package`, 1)

- `SqlModel.makeResolvers` → `const loadUser = batch(async (ids: readonly string[]) => { const rows = await db.selectFrom('users').selectAll().where('id', 'in', ids).where('deleted_at', 'is', null).execute(); const by = new Map(rows.map((r) => [r.id, r])); return ids.map((id) => (by.has(id) ? ok(by.get(id)!) : err(new NotFound({ id })))); })`

**Still open; what you write today** (`open`, 1)

- `SqlModel.makeRepository` → Q-C28-01. Today: `const users = { insert: (input: UserInsert) => query((db, signal) => db.insertInto('users').values(input).returningAll().executeTakeFirstOrThrow({ signal })), findById, update, remove }`, each an op traced with `traced('users.insert', …)`

### Recipe: the repository, written out (Kysely)

```ts reference
import { NamedError, airlock, op } from '@better-effect/core';
import { traced } from '@better-effect/opentelemetry';
import type { Insertable, Kysely, Updateable } from 'kysely';

type Deps = { db: Kysely<DB> };
type UserInsert = Insertable<DB['users']>;
type UserUpdate = Updateable<DB['users']>;

export const users = {
  insert: (input: UserInsert) => traced('users.insert', op<{ errors: DbError; deps: Deps }>('insert')(async ({ deps, use }) =>
    use(airlock({ classify: toDbError })((signal) => deps.db.insertInto('users').values(input).returningAll().executeTakeFirstOrThrow({ signal }))))),

  findById: (id: string) => traced('users.findById', op<{ errors: NotFound | DbError; deps: Deps }>('findById')(async ({ deps, use, fail }) => {
    const row = await use(airlock({ classify: toDbError })((signal) => deps.db.selectFrom('users').selectAll()
      .where('id', '=', id).where('deleted_at', 'is', null).executeTakeFirst({ signal })));
    return row ?? fail(new NotFound({ id }));
  })),

  update: (id: string, patch: UserUpdate) => traced('users.update', op<{ errors: NotFound | DbError; deps: Deps }>('update')(async ({ deps, use, fail }) => {
    const row = await use(airlock({ classify: toDbError })((signal) => deps.db.updateTable('users').set(patch)
      .where('id', '=', id).where('deleted_at', 'is', null).returningAll().executeTakeFirst({ signal })));
    return row ?? fail(new NotFound({ id }));
  })),

  // soft delete: upstream `softDeleteColumn`. `now()` is the op clock, so fakeClock controls it in tests.
  remove: (id: string) => traced('users.remove', op<{ errors: DbError; deps: Deps }>('remove')(async ({ deps, use, now }) => {
    await use(airlock({ classify: toDbError })((signal) => deps.db.updateTable('users').set({ deleted_at: new Date(now()) })
      .where('id', '=', id).execute({ signal })));
  })),
};
```

Differences from upstream worth knowing: an update that matches no row is a typed `NotFound` here (upstream treats it as a defect); MySQL has no `returning`, so `insert` and `update` are followed by a select inside one transaction; insert/update defaults (timestamps, ids) are a line in the op or a column default (C28).

## Use these instead

- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): typed tables and queries in TypeScript, `db.transaction`, `sql` tag, `db.batch` on HTTP drivers. Fits because: promise API, tables are plain values, nested `tx.transaction` is a savepoint; G2 plans the SQL recipe (`airlocks/sql.ts`); Apache-2.0.
- [drizzle-valibot](https://www.npmjs.com/package/drizzle-valibot): `createSelectSchema` / `createInsertSchema` / `createUpdateSchema` from a Drizzle table. Fits because: row validators come from the table and are Standard Schema, so `decode(schema)(rows)` takes them as is; Apache-2.0.
- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- This module is the consumer of upstream `Model` (C28). C28 concluded: no `@better-effect/schema-model`, variants are ordinary schemas or come from the table (`drizzle-valibot`, Kysely `Selectable` / `Insertable` / `Updateable`), and the recommended route is Q-C28-01. `makeRepository` is recorded under the same question instead of a new one.
- Spans: upstream takes a `spanPrefix` and names spans `<prefix>.insert` and so on. Here each op is wrapped once with `traced('users.insert', op)` from `@better-effect/opentelemetry`; driver-level spans come from the OTel instrumentation of the driver (C24).
- The Drizzle spelling of the same repository: `db.insert(users).values(input).returning()`, `db.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt)))`, `db.update(users).set(patch).where(eq(users.id, id)).returning()`.
- Open: Q-C28-01 (recorded in C28; referenced here, not duplicated). Related: Q-C29-01 (`query` / `transaction` helper names), Q-C25-02 (same package-or-recipe family).

---
<!-- file: api/packages/effect/sql/SqlResolver.md -->

# packages/effect/sql/SqlResolver → better-effect

Upstream purpose: Batched SQL lookups. Requests made close together are collected and answered by one query: results matched to requests by position, grouped by a key (many rows per request), looked up by id (one row or "not found" per request), or written with no result. Requests and rows go through schemas, and requests issued inside different transactions are kept in separate batches.

Module disposition: package → `@better-effect/cache` `batch(loader)`: the loader runs one `where id in (…)` query through the query builder and returns one `Result` per key; rows are checked with `decode(schema)`

Package fate: see package summary (`sql/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SqlRequest` | interface | `not-needed` | No request object: the key is the request, `loadUser(id)` where `const loadUser = batch(loadUsers)` | Same as C11 `Request`: nothing to construct |
| `request` | const | `package` | `const user = await use(loadUser(id))` | Calling the batched loader is the request. Both upstream call styles (direct and curried) collapse into a function call |
| `SqlRequest` | const | `not-needed` | `loadUser(id)`; for composite keys a literal: `loadMembership({ teamId, userId })` with `batch(loader, { key: (k) => k.teamId + ':' + k.userId })` | Upstream derives equality and hashing from the payload; `batch` takes a `key` function (option names: Q-C11-02) |
| `ordered` | const | `package` | `const insertEvents = batch(async (rows: readonly NewEvent[]) => { const saved = await db.insertInto('events').values(rows).returningAll().execute(); return saved.map((r) => ok(r)); })` | Positional matching: fine for `insert … returning`, where databases return rows in input order. For lookups prefer keyed matching (`findById`), which cannot go out of step. A count mismatch is a defect (see `SqlError.ResultLengthMismatch`) |
| `grouped` | const | `package` | `const loadPosts = batch(async (userIds: readonly string[]) => { const rows = await db.selectFrom('posts').selectAll().where('user_id', 'in', userIds).execute(); const by = Map.groupBy(rows, (r) => r.user_id); return userIds.map((id) => ok(by.get(id) ?? [])); })` | `Map.groupBy` (ES2024) is the grouping step; a key with no rows gets an empty array, not a failure |
| `findById` | const | `package` | `const loadUser = batch(async (ids: readonly string[]) => { const rows = await db.selectFrom('users').selectAll().where('id', 'in', ids).execute(); const by = new Map(rows.map((r) => [r.id, r])); return ids.map((id) => (by.has(id) ? ok(by.get(id)!) : err(new NotFound({ id })))); })` | One `Result` per key, in key order (contract: Q-C11-02). `NotFound` is typed per key, so one missing id does not fail its neighbours |
| `void` | re-export | `package` | `const touch = batch(async (ids: readonly string[]) => { await db.updateTable('users').set({ seen_at: new Date() }).where('id', 'in', ids).execute(); return ids.map(() => ok(undefined)); })` | Write batching with nothing to return. For plain bulk inserts you usually already hold the array: `db.insertInto('events').values(rows)` needs no batching layer |

## You already have this

A request class, a resolver class and four constructors to say "collect the ids, run one `IN` query, hand the rows back".

**Provided by a `@better-effect/*` package** (`package`, 5)

- `SqlResolver.request` → `const user = await use(loadUser(id))`
- `SqlResolver.ordered` → `const insertEvents = batch(async (rows: readonly NewEvent[]) => { const saved = await db.insertInto('events').values(rows).returningAll().execute(); return saved.map((r) => ok(r)); })`
- `SqlResolver.grouped` → `const loadPosts = batch(async (userIds: readonly string[]) => { const rows = await db.selectFrom('posts').selectAll().where('user_id', 'in', userIds).execute(); const by = Map.groupBy(rows, (r) => r.user_id); return userIds.map((id) => ok(by.get(id) ?? [])); })`
- `SqlResolver.findById` → `const loadUser = batch(async (ids: readonly string[]) => { const rows = await db.selectFrom('users').selectAll().where('id', 'in', ids).execute(); const by = new Map(rows.map((r) => [r.id, r])); return ids.map((id) => (by.has(id) ? ok(by.get(id)!) : err(new NotFound({ id })))); })`
- `SqlResolver.void` → `const touch = batch(async (ids: readonly string[]) => { await db.updateTable('users').set({ seen_at: new Date() }).where('id', 'in', ids).execute(); return ids.map(() => ok(undefined)); })`

**The concept is gone; write this instead** (`not-needed`, 2)

- `SqlResolver.SqlRequest` (interface) → No request object: the key is the request, `loadUser(id)` where `const loadUser = batch(loadUsers)`
- `SqlResolver.SqlRequest` (const) → `loadUser(id)`; for composite keys a literal: `loadMembership({ teamId, userId })` with `batch(loader, { key: (k) => k.teamId + ':' + k.userId })`

### Recipe: a batched, checked lookup

```ts reference
import { err, ok, op } from '@better-effect/core';
import { batch } from '@better-effect/cache';

// built once per `db` in the composition root: wire({ loadUser: ({ db }: { db: Db }) => makeLoadUser(db) })
export const makeLoadUser = (db: Kysely<DB>) =>
  batch(async (ids: readonly string[]) => {
    const rows = await db.selectFrom('users').selectAll().where('id', 'in', ids).execute();
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => (byId.has(id) ? ok(byId.get(id)!) : err(new NotFound({ id }))));
  });

const greeting = (id: string) =>
  op<{ errors: NotFound; deps: { loadUser: ReturnType<typeof makeLoadUser> } }>('greeting')(async ({ deps, use }) => {
    const user = await use(deps.loadUser(id)); // N calls in the same tick → one query
    return 'hello ' + user.name;
  });
```

The exact loader contract (how a loader signals a database failure for the whole batch, whether it receives `signal`, option names such as `maxBatch` and `windowMs`) is Q-C11-02; the snippet follows the C11 spelling.

## Use these instead

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): typed tables and queries in TypeScript, `db.transaction`, `sql` tag, `db.batch` on HTTP drivers. Fits because: promise API, tables are plain values, nested `tx.transaction` is a savepoint; G2 plans the SQL recipe (`airlocks/sql.ts`); Apache-2.0.
- [dataloader](https://www.npmjs.com/package/dataloader): the classic batch-and-cache loader, if you are not using `@better-effect/cache`. Fits because: plain promises; shown only as the well-known reference for the batching contract (Q-C11-02); MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Reuses the C11 mapping of `Request` / `RequestResolver` → `@better-effect/cache` `batch(loader)`; nothing new is proposed here.
- Upstream never merges requests from different transactions into one query. With an explicit `db` dep the same rule reads "one batch per `deps.db`": whether `batch` groups by deps is Q-C20-02 (referenced). Until that is answered, create the batched loader per transaction scope or do not batch inside transactions.
- Schemas: upstream encodes each request and decodes each row. Here the loader may end with `decode(z.array(User))(rows)` when rows need checking; see `sql/SqlSchema`.
- Empty `IN` lists: `batch` never calls the loader with zero keys; if you call the builder yourself, Kysely's `HandleEmptyInListsPlugin` or an early `if (ids.length === 0) return []` avoids invalid SQL.
- Nothing to install beyond the query builder: batching is `@better-effect/cache`. `dataloader` is listed only as the familiar reference implementation of the same contract.

---
<!-- file: api/packages/effect/sql/SqlSchema.md -->

# packages/effect/sql/SqlSchema → better-effect

Upstream purpose: Five small wrappers that put schemas around a query function: encode the request with one schema, run the query, then decode all rows, a non-empty list of rows, the first row (failing when there is none), the first row as an optional value, or nothing at all.

Module disposition: package → `@better-effect/schema` `decode(schema)(rows)` after the query, inside an ordinary op; "no row" is `undefined` or a typed `NotFound` failure you raise

Package fate: see package summary (`sql/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `findAll` | const | `package` | `const rows = await use(query((db, signal) => db.selectFrom('users').selectAll().where('team_id', '=', teamId).execute({ signal }))); return use(decode(z.array(User))(rows));` | Errors declared: `DbError \| ParseError`. Request encoding (typed value → driver value) is the encode direction, Q-C08-11; today the query builder serialises parameters and you convert by hand where needed (`d.toISOString()`) |
| `findNonEmpty` | const | `package` | `const users = await use(decode(z.array(User))(rows)); if (users.length === 0) return fail(new NotFound({ id: teamId })); return users as [User, ...User[]];` | Or let the validator say it: `decode(z.array(User).check(z.minLength(1)))(rows)` fails with `ParseError`. Upstream fails with its generic no-such-element error; a named `NotFound` reads better |
| `void` | re-export | `package` | `await use(query((db, signal) => db.deleteFrom('sessions').where('user_id', '=', userId).execute({ signal })));` | Nothing to decode; the op returns `void`. Validate the input before it reaches the query with `decode(Input)(raw)` at the edge |
| `findOne` | const | `package` | `const row = await use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))); if (row === undefined) return fail(new NotFound({ id })); return use(decode(User)(row));` | Errors declared: `NotFound \| DbError \| ParseError`. Kysely also has `executeTakeFirstOrThrow()`, but that throws (a defect); the explicit check keeps "not found" typed |
| `findOneOption` | const | `package` | `const row = await use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))); return row === undefined ? undefined : use(decode(User)(row));` | No Option: the op returns `User \| undefined` (convention: optional = `T \| undefined`) |

## You already have this

Five combinators for "run the query, then validate the rows". It is two lines; here they are.

**Provided by a `@better-effect/*` package** (`package`, 5)

- `SqlSchema.findAll` → `const rows = await use(query((db, signal) => db.selectFrom('users').selectAll().where('team_id', '=', teamId).execute({ signal }))); return use(decode(z.array(User))(rows));`
- `SqlSchema.findNonEmpty` → `const users = await use(decode(z.array(User))(rows)); if (users.length === 0) return fail(new NotFound({ id: teamId })); return users as [User, ...User[]];`
- `SqlSchema.void` → `await use(query((db, signal) => db.deleteFrom('sessions').where('user_id', '=', userId).execute({ signal })));`
- `SqlSchema.findOne` → `const row = await use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))); if (row === undefined) return fail(new NotFound({ id })); return use(decode(User)(row));`
- `SqlSchema.findOneOption` → `const row = await use(query((db, signal) => db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal }))); return row === undefined ? undefined : use(decode(User)(row));`

### Recipe: one checked query, start to finish

```ts reference
import { NamedError, airlock, op } from '@better-effect/core';
import { decode, type ParseError } from '@better-effect/schema';
import * as z from 'zod/mini';

const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() });
type User = z.output<typeof User>;
class NotFound extends NamedError('NotFound')<{ id: string }> {}

export const findUser = (id: string) =>
  op<{ errors: NotFound | DbError | ParseError; deps: { db: Kysely<DB> } }>('findUser')(async ({ deps, use, fail }) => {
    const row = await use(airlock({ classify: toDbError })((signal) => deps.db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst({ signal })));
    if (row === undefined) return fail(new NotFound({ id }));
    return use(decode(User)(row));
  });
```

With a typed builder the row type is already known at compile time, so the `decode` step is a choice: keep it where the database is shared with other writers or where columns carry JSON, drop it where the table definition is the single source of truth.

## Use these instead

- [valibot](https://www.npmjs.com/package/valibot): validator for rows and request payloads (`z.object`, `z.array`, `z.pipe`, `z.transform`). Fits because: implements Standard Schema; `decode(z.array(User))(rows)` is the whole of upstream `SqlSchema`; MIT.
- [drizzle-valibot](https://www.npmjs.com/package/drizzle-valibot): `createSelectSchema` / `createInsertSchema` / `createUpdateSchema` from a Drizzle table. Fits because: row validators come from the table and are Standard Schema, so `decode(schema)(rows)` takes them as is; Apache-2.0.
- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- `decode` is curried (`decode(schema)(input)` → `Op`, C11 convention; the P03 spelling `decode(schema, input)` is Q-P03-03, applied in R-B: curried everywhere (user to confirm, H1 §6)).
- Table-first alternative (Q-C28-01, referenced): with Drizzle, `createSelectSchema(users)` from `drizzle-valibot` gives the row validator without writing it twice.
- Request encoding (typed value → driver value) is the encode direction, Q-C08-11; today the query builder serialises parameters and you convert by hand where needed (`d.toISOString()`).

---
<!-- file: api/packages/effect/sql/SqlStream.md -->

# packages/effect/sql/SqlStream → better-effect

Upstream purpose: One helper that turns a push-style row source with pause and resume controls (a driver cursor or query stream) into a pull-based stream with a bounded buffer: when the buffer fills the source is paused, and it is resumed once the consumer has caught up.

Module disposition: platform → Web Streams `ReadableStream` (`pull` and `desiredSize` are the pause/resume protocol), or simply the async iterator the driver or query builder already returns (`.stream()`); operators from `@better-effect/stream`

Package fate: see package summary (`sql/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `asyncPauseResume` | const | `platform` | `new ReadableStream<Row>({ start(c) { src.on('data', (row) => { c.enqueue(row); if ((c.desiredSize ?? 0) <= 0) src.pause(); }); src.on('end', () => c.close()); src.on('error', (e) => c.error(e)); }, pull() { src.resume(); }, cancel() { src.destroy(); } }, { highWaterMark: 128 })` | Usually you need none of it: `for await (const row of db.selectFrom('events').selectAll().stream(100))` (Kysely), or `Readable.toWeb(client.query(new QueryStream(text, params)))` with `pg-query-stream`. Upstream's default buffer of 128 is `highWaterMark: 128` |

## You already have this

Backpressure, reinvented with a queue and two callbacks. `ReadableStream` already has `pull`.

**The platform already does it** (`platform`, 1)

- `SqlStream.asyncPauseResume` → `new ReadableStream<Row>({ start(c) { src.on('data', (row) => { c.enqueue(row); if ((c.desiredSize ?? 0) <= 0) src.pause(); }); src.on('end', () => c.close()); src.on('error', (e) => c.error(e)); }, pull() { src.resume(); }, cancel() { src.destroy(); } }, { highWaterMark: 128 })`

### Recipe: streaming rows through an op

```ts reference
import { op } from '@better-effect/core';

export const exportEvents = (write: (line: string) => Promise<void>) =>
  op<{ deps: { db: Kysely<DB> } }>('exportEvents')(async ({ deps, signal }) => {
    let count = 0;
    for await (const row of deps.db.selectFrom('events').selectAll().orderBy('id').stream({ chunkSize: 500, signal })) {
      await write(JSON.stringify(row)); // awaiting here is the backpressure
      count += 1;
    }
    return count;
  });
```

A cursor holds a connection for as long as the loop runs; breaking out of the loop or aborting the signal releases it. A typed failure in the middle of a stream is Q-C08-10 (stream error typing), referenced.

## Use these instead

Nothing to install: `ReadableStream` and `for await` are on every C-02 runtime. Optional:

- [pg-query-stream](https://www.npmjs.com/package/pg-query-stream): cursor-backed row stream for `pg`. Fits because: a Node `Readable`, so `for await (const row of stream)` gives backpressure for free and `Readable.toWeb(stream)` feeds `@better-effect/stream`; MIT.
- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.

## Notes and gaps

- Kysely 0.29 `stream()` accepts a chunk size or an options object; the `signal` field in the recipe follows its abortable options. With older versions, check `signal.aborted` inside the loop.
- Pipelines over row streams use the `@better-effect/stream` operators (N-C08-05: `map`, `filter`, `batch`, `mapOp`, …), which take any `AsyncIterable` or `ReadableStream`.
- Referenced: Q-C08-10 (stream error typing), Q-P03-01 (stream operator scope).

---
<!-- file: api/packages/effect/sql/Statement.md -->

# packages/effect/sql/Statement → better-effect

Upstream purpose: The SQL statement builder behind the client. A tagged template produces a statement made of segments (raw literals, escaped identifiers, bound parameters, and helpers for `IN` lists, multi-row inserts, single and multi-row updates, plus dialect-specific custom segments). Fragments compose with `and`, `or`, `csv` and `join`. A per-dialect compiler turns segments into SQL text and a parameter list, with optional renaming of identifiers and result keys. A statement is itself runnable (rows, raw result, value arrays, stream, unprepared) and each execution gets a database client span; context references allow a statement transformer, driver-span parenting and a custom span name.

Module disposition: out-of-scope (recipe: airlocks/sql.ts; Q-P3-18 open: disposition word) → the query builder behind the SQL recipe (`airlocks/sql.ts`): Kysely's typed builder and `sql` template tag (`sql.ref`, `sql.id`, `sql.lit`, `sql.raw`, `sql.join`, `sql.val`), or Drizzle's builder and `sql` tag; compiled by the library's dialect, executed with `execute({ signal })`, lifted with `airlock` (or the `query` helper of the recipes, S-sql-16; ⚑ D-14, open)

Package fate: see package summary (`sql/index`)

## Exports (50)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FragmentTypeId` | const | `not-needed` | Nothing to write; test with `isExpression(x)` from `kysely` (Drizzle: `is(x, SQL)`) if you ever must | No runtime type-id brands |
| `FragmentTypeId` | type | `not-needed` | Nothing to write; the fragment type is `RawBuilder<T>` (Kysely) or `SQL<T>` (Drizzle) | No runtime type-id brands |
| `SegmentTypeId` | const | `not-needed` | Nothing to write; segments are the builder's internal nodes | No runtime type-id brands |
| `SegmentTypeId` | type | `not-needed` | Nothing to write; segments are the builder's internal nodes | No runtime type-id brands |
| `Fragment` | interface | `out-of-scope` | `` const visible = sql<boolean>`deleted_at is null and tenant_id = ${tenantId}` ``, reused as `db.selectFrom('users').selectAll().where(visible)` | Kysely `RawBuilder<T>` is an expression usable anywhere the builder takes one; Drizzle `SQL<T>` likewise (`.where(visible)`); recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `fragment` | const | `out-of-scope` | `` sql`${a} ${b}` `` or `sql.join([a, b], sql.raw(' '))` | Fragments are assembled by nesting templates, not by listing segments; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Dialect` | type | `platform` | `type DialectName = 'postgres' \| 'mysql' \| 'sqlite' \| 'mssql'` | A string union if you need to branch; normally the dialect is the object you constructed (`new PostgresDialect(…)`) and nothing asks for its name. Upstream also knows `clickhouse`; use that database's own client |
| `Statement` | interface | `out-of-scope` | `const q = db.selectFrom('users').selectAll().where('id', '=', id)`; run: `await q.execute({ signal })`; inspect: `q.compile()` → `{ sql, parameters }`; raw tag: `` await sql<User>`select * from users where id = ${id}`.execute(db, { signal }) `` | A builder object is not an op and is not awaitable until `execute`: laziness without a runtime. Upstream members: rows → `execute()`, `raw` → the tag's `QueryResult` (`rows`, `numAffectedRows`, `insertId`), `stream` → `.stream()`, `values` → driver row mode (pg `rowMode: 'array'`), `withoutTransform` → `db.withoutPlugins()`, `unprepared` → the driver's simple-query call, `compile` → `.compile()` (Drizzle `.toSQL()`); recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Transformer` | type | `out-of-scope` | `const tenantGuard: KyselyPlugin = { transformQuery: (args) => rewrite(args.node), transformResult: async (args) => args.result }`, installed with `db.withPlugin(tenantGuard)` | A hook that rewrites every statement before it runs is a Kysely plugin. For "set a session variable first", prefer an explicit transaction: `` await sql`select set_config('app.tenant', ${tenant}, true)`.execute(trx) ``; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `CurrentTransformer` | const | `not-needed` | `{ ...deps, db: deps.db.withPlugin(tenantGuard) }` for the sub-tree that needs it | A context reference becomes a different value under the same dep name; visible in the code that sets it |
| `SpanPropagationEnabled` | const | `not-needed` | Nothing to enable: register `new PgInstrumentation()` in the OTel SDK; its spans are children of the active `traced('users.findById', op)` span through OTel context | Upstream needs a flag because its fiber context is not the driver's async context. With native async, `AsyncLocalStorage`-based OTel context already flows into the driver (C24) |
| `SpanNameGenerator` | const | `standard` | `traced('users.findById', op)` for your span; driver spans are named by the instrumentation per the OTel database conventions | To customise driver spans use the instrumentation's hooks: `new PgInstrumentation({ requestHook: (span, info) => span.setAttribute('app.query', info.query.name ?? '') })`. Span options on `traced`: Q-C12-02 |
| `isFragment` | const | `out-of-scope` | `isExpression(x)` from `kysely`; Drizzle: `is(x, SQL)` | Rarely needed outside helper libraries; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `isCustom` | const | `not-needed` | Nothing to test: a dialect-specific construct is a function returning a fragment, `` const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb` `` | Custom segments exist so drivers can extend upstream's compiler. With a template tag the extension point is a function |
| `Segment` | type | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `Literal` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `literal` | const | `out-of-scope` | `sql.raw('now()')` for SQL text, `sql.lit(100)` for an inlined, escaped value | Raw text is not escaped in either library: never pass user input to `sql.raw`. Drizzle: `sql.raw('now()')`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Identifier` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `identifier` | const | `out-of-scope` | `sql.ref('users.email')` (column), `sql.table('users')` (table), `sql.id('users', 'email')` (arbitrary identifier parts) | Quoted by the dialect. Drizzle: `sql.identifier('email')`. In the typed builder you just name the column: `.select('users.email')`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Parameter` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `parameter` | const | `out-of-scope` | Interpolate it: `` sql`select * from users where id = ${id}` ``; explicit form `sql.val(id)` | Every interpolated value is a bound parameter, never string concatenation. Drizzle: `sql.param(id)`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `ArrayHelper` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `arrayHelper` | const | `out-of-scope` | `db.selectFrom('users').selectAll().where('id', 'in', ids)`; in a raw tag: `` sql`id in (${sql.join(ids)})` `` | Drizzle: `inArray(users.id, ids)`. Mind the empty list (Kysely `HandleEmptyInListsPlugin`, or return early); recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `RecordInsertHelper` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `recordInsertHelper` | const | `out-of-scope` | `await db.insertInto('users').values(rows).returningAll().execute({ signal })` | One object or an array; column list and placeholders are derived and type-checked against the table. Drizzle: `db.insert(users).values(rows).returning()`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `RecordUpdateHelper` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `recordUpdateHelper` | const | `out-of-scope` | `await db.insertInto('users').values(rows).onConflict((oc) => oc.column('id').doUpdateSet((eb) => ({ name: eb.ref('excluded.name') }))).execute({ signal })` | Upstream compiles `update … from (values …) as alias`. The usual bulk-update idiom with a builder is an upsert keyed on the id; the literal `values` form can be written with the `sql` tag when rows must already exist. Drizzle: `.onConflictDoUpdate({ target: users.id, set: { name: sql.raw('excluded.name') } })`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `RecordUpdateHelperSingle` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Part of upstream's statement AST. The query builder has its own (Kysely `OperationNode`, Drizzle `SQL` chunks); app code never touches it |
| `recordUpdateHelperSingle` | const | `out-of-scope` | `const { id, ...patch } = user; await db.updateTable('users').set(patch).where('id', '=', id).execute({ signal })` | The "omit these columns" argument is a rest destructuring. Drizzle: `db.update(users).set(patch).where(eq(users.id, id))`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Custom` | interface | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | Custom segments are how upstream drivers add dialect syntax to the shared compiler; here that is a plain function returning a fragment (see `custom`) |
| `custom` | const | `out-of-scope` | `` const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb` ``; `` const tsQuery = (q: string) => sql<boolean>`search @@ websearch_to_tsquery(${q})` `` | One function per construct, typed by its return (`RawBuilder<T>`). No registration with a compiler; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `PrimitiveKind` | type | `not-needed` | Nothing to declare: the driver decides how a `Date`, `bigint` or `Uint8Array` is sent; your column types say what comes back | Upstream uses the kind to pick per-dialect encodings in its helpers |
| `Helper` | type | `not-needed` | Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` `` | A union of the helper segments above; no counterpart needed |
| `Constructor` | interface | `out-of-scope` | `import { sql } from 'kysely'` plus the `db` builder: `db.selectFrom`, `db.insertInto`, `db.updateTable`, `db.deleteFrom` | Upstream members: `sql(name)` → `sql.ref` / `sql.id`; `unsafe(text, params)` → `CompiledQuery.raw(text, params)` run with `db.executeQuery(…)`; `literal` → `sql.raw`; `in` → `where(col, 'in', xs)`; `insert` / `update` / `updateValues` → `values` / `set` / upsert; `and` / `or` / `csv` / `join` → below; `onDialect` / `onDialectOrElse` → not needed in an app that targets one database, otherwise `switch (dialectName)`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `new Kysely<DB>({ dialect })`: constructing the builder is constructing the statement constructor | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us |
| `statement` | const | `out-of-scope` | `` sql<User>`select * from users where email = ${email}` `` | The tag keeps strings and values apart; values become parameters; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `join` | function | `out-of-scope` | `sql.join(parts, sql.raw(' union all '))` | Separator is itself a fragment; default separator is a comma. Wrap in parentheses yourself: `` sql`(${sql.join(parts, sql.raw(' or '))})` ``. Drizzle: `sql.join(parts, sql.raw(' union all '))`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `and` | const | `out-of-scope` | `.where((eb) => eb.and([eb('tenant_id', '=', tenant), eb('deleted_at', 'is', null)]))`; object form `eb.and({ tenant_id: tenant, active: true })` | An empty list compiles to `1 = 1`, like upstream's fallback. Drizzle: `and(eq(users.tenantId, tenant), isNull(users.deletedAt))`, where `undefined` members are skipped, which makes optional filters pleasant; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `or` | const | `out-of-scope` | `.where((eb) => eb.or([eb('role', '=', 'admin'), eb('role', '=', 'owner')]))` | An empty `or` compiles to `1 = 0` in Kysely (upstream falls back to `1=1`; the builder's choice is the logically correct one). Drizzle: `or(…)`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `csv` | const | `out-of-scope` | `` sql`order by ${sql.join(columns.map((col) => sql.ref(col)))}` `` | `sql.join` with its default comma. Upstream's optional prefix (emit `order by` only when the list is non-empty) is a conditional: `columns.length > 0 ? orderBy : undefined`, applied with `.$if(columns.length > 0, (qb) => qb.orderBy(…))` in the builder; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `Compiler` | interface | `out-of-scope` | `const { sql: text, parameters } = query.compile()` | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us. The compiler is the dialect's `QueryCompiler` (`PostgresQueryCompiler`, `MysqlQueryCompiler`, `SqliteQueryCompiler`); you only ever see its output |
| `CompilerOptions` | type | `out-of-scope` | `new PostgresDialect({ pool })`: placeholder style (`$1` vs `?`), identifier quoting and `returning` support come with the dialect | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us |
| `makeCompiler` | const | `out-of-scope` | `new Kysely<DB>({ dialect: new MysqlDialect({ pool }) })` | Driver-authoring surface. better-effect ships no SQL engine (DL-05), so there is no place to plug a driver into; a new database is supported by writing a dialect for the query builder (Kysely `Dialect` / `Driver` / `DatabaseConnection`), not for us. For an unsupported database, subclass `DefaultQueryCompiler` in a community dialect |
| `makeCompilerSqlite` | const | `out-of-scope` | `new Kysely<DB>({ dialect: new SqliteDialect({ database }) })`; Drizzle: `drizzle(client)` from `drizzle-orm/libsql` or `drizzle-orm/better-sqlite3` | SQLite placeholders and quoting are the SQLite dialect |
| `defaultEscape` | function | `platform` | `const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"'` | Only if you build SQL text outside the builder. Inside it, `sql.id(name)` / `sql.ref(name)` quote per dialect (backticks for MySQL) |
| `primitiveKind` | const | `platform` | `value === null ? 'null' : value instanceof Date ? 'Date' : value instanceof Uint8Array ? 'Uint8Array' : typeof value` | `typeof` and `instanceof`. Drivers do this themselves when serialising parameters |
| `defaultTransforms` | const | `out-of-scope` | `new Kysely<DB>({ dialect, plugins: [new CamelCasePlugin()] })`; Drizzle: `drizzle(pool, { casing: 'snake_case' })` | snake_case columns ↔ camelCase keys, both directions. For nested JSON columns Kysely needs `ParseJSONResultsPlugin` (note: `CamelCasePlugin` renames keys inside nested plain objects and arrays by default, JSON column values included; `maintainNestedObjectKeys: true` keeps them as stored; verified kysely 0.29.9. Drizzle `casing` renames columns only); upstream's `nested` flag is that choice; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `spanTarget` | const | `standard` | Nothing to compute: `@opentelemetry/instrumentation-pg` sets `db.namespace`, `server.address` and `server.port` on its spans | OpenTelemetry database semantic conventions, implemented by the instrumentation (C24: stock OTel SDK) |
| `spanName` | const | `standard` | `traced('users.findById', op)` names the operation span; the driver span name comes from the instrumentation | Upstream falls back from target to system name to a fixed string. Nobody should have to maintain that |
| `executeBatch` | const | `out-of-scope` | `await db.batch([db.insert(users).values(u), db.update(teams).set({ size: bump }).where(eq(teams.id, u.teamId))])` (Drizzle on libSQL, D1, Neon HTTP) | One round trip, implicit transaction on those drivers. On pooled TCP drivers the equivalent is a transaction: `transaction(body)` (assumed, Q-C29-01). Kysely has no batch call; use a transaction. `bump` is `` sql`size + 1` ``; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |

## You already have this

Fifty exports to build a string and a parameter array. A query builder is a fine thing to have; two of them in one process is a hobby.

**The platform already does it** (`platform`, 3)

- `Statement.Dialect` → `type DialectName = 'postgres' | 'mysql' | 'sqlite' | 'mssql'`
- `Statement.defaultEscape` → `const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"'`
- `Statement.primitiveKind` → `value === null ? 'null' : value instanceof Date ? 'Date' : value instanceof Uint8Array ? 'Uint8Array' : typeof value`

**A standard already covers it** (`standard`, 3)

- `Statement.SpanNameGenerator` → `traced('users.findById', op)` for your span; driver spans are named by the instrumentation per the OTel database conventions
- `Statement.spanTarget` → Nothing to compute: `@opentelemetry/instrumentation-pg` sets `db.namespace`, `server.address` and `server.port` on its spans
- `Statement.spanName` → `traced('users.findById', op)` names the operation span; the driver span name comes from the instrumentation

**The query builder does it (behind the SQL recipe)** (`out-of-scope`, recipe (Q-P3-18), 21)

- `Statement.Fragment` → `` const visible = sql<boolean>`deleted_at is null and tenant_id = ${tenantId}` ``, reused as `db.selectFrom('users').selectAll().where(visible)`
- `Statement.fragment` → `` sql`${a} ${b}` `` or `sql.join([a, b], sql.raw(' '))`
- `Statement.Statement` → `const q = db.selectFrom('users').selectAll().where('id', '=', id)`; run: `await q.execute({ signal })`; inspect: `q.compile()` → `{ sql, parameters }`; raw tag: `` await sql<User>`select * from users where id = ${id}`.execute(db, { signal }) ``
- `Statement.Transformer` → `const tenantGuard: KyselyPlugin = { transformQuery: (args) => rewrite(args.node), transformResult: async (args) => args.result }`, installed with `db.withPlugin(tenantGuard)`
- `Statement.isFragment` → `isExpression(x)` from `kysely`; Drizzle: `is(x, SQL)`
- `Statement.literal` → `sql.raw('now()')` for SQL text, `sql.lit(100)` for an inlined, escaped value
- `Statement.identifier` → `sql.ref('users.email')` (column), `sql.table('users')` (table), `sql.id('users', 'email')` (arbitrary identifier parts)
- `Statement.parameter` → Interpolate it: `` sql`select * from users where id = ${id}` ``; explicit form `sql.val(id)`
- `Statement.arrayHelper` → `db.selectFrom('users').selectAll().where('id', 'in', ids)`; in a raw tag: `` sql`id in (${sql.join(ids)})` ``
- `Statement.recordInsertHelper` → `await db.insertInto('users').values(rows).returningAll().execute({ signal })`
- `Statement.recordUpdateHelper` → `await db.insertInto('users').values(rows).onConflict((oc) => oc.column('id').doUpdateSet((eb) => ({ name: eb.ref('excluded.name') }))).execute({ signal })`
- `Statement.recordUpdateHelperSingle` → `const { id, ...patch } = user; await db.updateTable('users').set(patch).where('id', '=', id).execute({ signal })`
- `Statement.custom` → `` const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb` ``; `` const tsQuery = (q: string) => sql<boolean>`search @@ websearch_to_tsquery(${q})` ``
- `Statement.Constructor` → `import { sql } from 'kysely'` plus the `db` builder: `db.selectFrom`, `db.insertInto`, `db.updateTable`, `db.deleteFrom`
- `Statement.statement` → `` sql<User>`select * from users where email = ${email}` ``
- `Statement.join` → `sql.join(parts, sql.raw(' union all '))`
- `Statement.and` → `.where((eb) => eb.and([eb('tenant_id', '=', tenant), eb('deleted_at', 'is', null)]))`; object form `eb.and({ tenant_id: tenant, active: true })`
- `Statement.or` → `.where((eb) => eb.or([eb('role', '=', 'admin'), eb('role', '=', 'owner')]))`
- `Statement.csv` → `` sql`order by ${sql.join(columns.map((col) => sql.ref(col)))}` ``
- `Statement.defaultTransforms` → `new Kysely<DB>({ dialect, plugins: [new CamelCasePlugin()] })`; Drizzle: `drizzle(pool, { casing: 'snake_case' })`
- `Statement.executeBatch` → `await db.batch([db.insert(users).values(u), db.update(teams).set({ size: bump }).where(eq(teams.id, u.teamId))])` (Drizzle on libSQL, D1, Neon HTTP)

**The concept is gone; write this instead** (`not-needed`, 18)

- `Statement.FragmentTypeId` (const) → Nothing to write; test with `isExpression(x)` from `kysely` (Drizzle: `is(x, SQL)`) if you ever must
- `Statement.FragmentTypeId` (type) → Nothing to write; the fragment type is `RawBuilder<T>` (Kysely) or `SQL<T>` (Drizzle)
- `Statement.SegmentTypeId` (const) → Nothing to write; segments are the builder's internal nodes
- `Statement.SegmentTypeId` (type) → Nothing to write; segments are the builder's internal nodes
- `Statement.CurrentTransformer` → `{ ...deps, db: deps.db.withPlugin(tenantGuard) }` for the sub-tree that needs it
- `Statement.SpanPropagationEnabled` → Nothing to enable: register `new PgInstrumentation()` in the OTel SDK; its spans are children of the active `traced('users.findById', op)` span through OTel context
- `Statement.isCustom` → Nothing to test: a dialect-specific construct is a function returning a fragment, `` const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb` ``
- `Statement.Segment` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.Literal` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.Identifier` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.Parameter` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.ArrayHelper` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.RecordInsertHelper` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.RecordUpdateHelper` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.RecordUpdateHelperSingle` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.Custom` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``
- `Statement.PrimitiveKind` → Nothing to declare: the driver decides how a `Date`, `bigint` or `Uint8Array` is sent; your column types say what comes back
- `Statement.Helper` → Nothing to declare: the type of a fragment is inferred from what you write, `` const active = sql<boolean>`deleted_at is null` ``

**Not our product area; write this instead** (`out-of-scope`, 5)

- `Statement.make` → `new Kysely<DB>({ dialect })`: constructing the builder is constructing the statement constructor
- `Statement.Compiler` → `const { sql: text, parameters } = query.compile()`
- `Statement.CompilerOptions` → `new PostgresDialect({ pool })`: placeholder style (`$1` vs `?`), identifier quoting and `returning` support come with the dialect
- `Statement.makeCompiler` → `new Kysely<DB>({ dialect: new MysqlDialect({ pool }) })`
- `Statement.makeCompilerSqlite` → `new Kysely<DB>({ dialect: new SqliteDialect({ database }) })`; Drizzle: `drizzle(client)` from `drizzle-orm/libsql` or `drizzle-orm/better-sqlite3`

### Upstream helper → builder, side by side

| Upstream (described) | Kysely | Drizzle |
|---|---|---|
| template with an identifier and a value | `` sql`select * from ${sql.table('users')} where id = ${id}` `` | `` sql`select * from ${users} where ${users.id} = ${id}` `` |
| `in` list | `.where('id', 'in', ids)` | `inArray(users.id, ids)` |
| insert rows, returning | `.insertInto('users').values(rows).returningAll()` | `db.insert(users).values(rows).returning()` |
| update one row, omitting keys | `.updateTable('users').set(patch).where('id', '=', id)` | `db.update(users).set(patch).where(eq(users.id, id))` |
| and / or | `eb.and([...])`, `eb.or([...])` | `and(...)`, `or(...)` |
| comma list / custom separator | `sql.join(xs)`, `sql.join(xs, sep)` | `sql.join(xs, sep)` |
| raw literal | `sql.raw(text)`, `sql.lit(value)` | `sql.raw(text)` |
| compile without running | `q.compile()` | `q.toSQL()` |
| name transforms | `CamelCasePlugin` | `casing: 'snake_case'` |

## Use these instead

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): typed tables and queries in TypeScript, `db.transaction`, `sql` tag, `db.batch` on HTTP drivers. Fits because: promise API, tables are plain values, nested `tx.transaction` is a savepoint; G2 plans the SQL recipe (`airlocks/sql.ts`); Apache-2.0.
- [@opentelemetry/instrumentation-pg](https://www.npmjs.com/package/@opentelemetry/instrumentation-pg): OpenTelemetry auto-instrumentation for `pg`: one client span per query, with `db.*` attributes. Fits because: registered once in the stock OTel SDK (C24); spans nest under the active `traced(...)` span through OTel context, no flag needed; Apache-2.0.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Library spellings were checked against the installed type definitions of kysely 0.29.9 and drizzle-orm 0.45.4 (for example `execute({ signal })`, `startTransaction()`, `savepoint`, `sql.ref` / `sql.id` / `sql.lit` / `sql.raw` / `sql.join` / `sql.val`, `CamelCasePlugin`, `FileMigrationProvider`; Drizzle `sql.identifier` / `sql.raw` / `sql.join` / `sql.param`, `inArray`, `transaction(fn, { isolationLevel })`, `DrizzleQueryError.cause`, `casing`).
- Why `recipe` and not `package`: a SQL builder with a dialect compiler is a product (DL-05). The recipes stay thin: they do not wrap, re-export or rename the builder's API; they only bridge it to ops (Q-C29-01).
- Observability (C24): one `traced(name, op)` span per operation from `@better-effect/opentelemetry`, driver spans from `@opentelemetry/instrumentation-pg` / `-mysql2` registered in `new NodeSDK({ instrumentations: [...] })`. On fetch-only runtimes without auto-instrumentation (Q-C24-02, referenced) the `traced` span around the query op is what you get.
- Statement transformers upstream are also how SQL comments carrying trace context get attached. With OTel that is the instrumentation's option (for pg: `addSqlCommenterCommentToQueries: true`), not app code.
- Multi-dialect helpers (`onDialect`, `onDialectOrElse`): library authors who must support several databases branch on a dialect name they pass around; an application targets one database and writes that database's SQL.
- Open: Q-C29-01 (recipe surface; recorded in `sql/index`). Referenced: Q-C12-02 (traced span options), Q-C24-02.

---
<!-- file: api/packages/effect/sql/index.md -->

# packages/effect/sql/index → better-effect

Upstream purpose: Barrel of upstream's SQL toolkit (`effect/unstable/sql`): a tagged-template SQL client with nested transactions, per-dialect statement compilation and tracing; the driver-facing connection contract; a classified error model; schema-checked query helpers; batched resolvers; a model-driven CRUD repository; a migration runner; and a callback-to-stream bridge for row cursors.

Module disposition: out-of-scope (recipe: airlocks/sql.ts; Q-P3-18 open: disposition word) → the SQL recipe (`airlocks/sql.ts`) (G2, DL-05) over the query builder and driver you already use; rows are checked with `decode(schema)` from `@better-effect/schema`, lookups are batched with `batch` from `@better-effect/cache`, migrations are a deploy-time tool

Package fate: not kept as a package: there is no `@better-effect/sql`. The area becomes the two SQL recipes G2 already lists (the SQL recipe (`airlocks/sql.ts`)), whose surface is small and still to be confirmed (Q-C29-01). Everything else dissolves: the client, statement builder, compiler and connection contract are the query builder and driver; errors are flat `NamedError` failures declared by the app (classifier: Q-C29-02); `SqlSchema` is `decode`; `SqlResolver` is `batch`; `SqlModel` follows Q-C28-01; `Migrator` is a migration CLI or the builder's own migrator; `SqlStream` is `ReadableStream`. The per-driver upstream packages (pg, mysql2, sqlite, libsql, mssql, clickhouse, d1 clients) follow the same fate: use the driver through the query builder's dialect.

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Migrator` | namespace-re-export | `tooling` | `npx drizzle-kit migrate`, or `await new Migrator({ db, provider }).migrateToLatest()` (Kysely) in a deploy script | See `sql/Migrator`: schema changes are a deploy step (C16 stance) |
| `SqlClient` | namespace-re-export | `out-of-scope` | `deps: { db: Kysely<DB> }`, built once in `wire({ db: () => new Kysely<DB>({ dialect }) })`; transactions through the recipe: `transaction(body)` (specified in the recipe spec; whether recipes ship at all is ⚑ D-14, open) | See `sql/SqlClient`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| `SqlConnection` | namespace-re-export | `out-of-scope` | `new Pool({ connectionString })` from `pg`, handed to the dialect: `new PostgresDialect({ pool })` | See `sql/SqlConnection`: the connection contract is the driver's (Q-C10-02: rely on driver pools) |
| `SqlError` | namespace-re-export | `core` | `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` plus the tags you handle, e.g. `class EmailTaken extends NamedError('EmailTaken')<{ email: string }> {}` | See `sql/SqlError`: flat NamedError failures; whether a recipe classifies driver errors is Q-C29-02 |
| `SqlModel` | namespace-re-export | `open` | Q-C28-01. Today: five short ops over the query builder, grouped in a plain object: `const users = { insert, update, findById, remove }` | See `sql/SqlModel`: repository helper vs recipe is part of Q-C28-01 |
| `SqlResolver` | namespace-re-export | `package` | `const loadUser = batch(async (ids: readonly string[]) => { … })` from `@better-effect/cache` | See `sql/SqlResolver` |
| `SqlSchema` | namespace-re-export | `package` | `const users = await use(decode(z.array(User))(rows))` from `@better-effect/schema` | See `sql/SqlSchema` |
| `SqlStream` | namespace-re-export | `platform` | `for await (const row of db.selectFrom('users').selectAll().stream())`; from a callback source, `new ReadableStream({ start, pull, cancel })` | See `sql/SqlStream` |
| `Statement` | namespace-re-export | `out-of-scope` | `` sql<User>`select * from ${sql.table('users')} where id = ${id}`.execute(db, { signal }) `` (Kysely `sql` tag), or the typed builder: `db.selectFrom('users').selectAll().where('id', '=', id)` | See `sql/Statement`; recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |

## You already have this

A query builder, a compiler, a pool protocol, a migrator and an ORM-shaped repository, all so SQL can return the house effect type. Kysely and Drizzle already return promises.

**The platform already does it** (`platform`, 1)

- `sql.SqlStream` → `for await (const row of db.selectFrom('users').selectAll().stream())`; from a callback source, `new ReadableStream({ start, pull, cancel })`

**Already in `@better-effect/core`** (`core`, 1)

- `sql.SqlError` → `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` plus the tags you handle, e.g. `class EmailTaken extends NamedError('EmailTaken')<{ email: string }> {}`

**Provided by a `@better-effect/*` package** (`package`, 2)

- `sql.SqlResolver` → `const loadUser = batch(async (ids: readonly string[]) => { … })` from `@better-effect/cache`
- `sql.SqlSchema` → `const users = await use(decode(z.array(User))(rows))` from `@better-effect/schema`

**The query builder does it (behind the SQL recipe)** (`out-of-scope`, recipe (Q-P3-18), 2)

- `sql.SqlClient` → `deps: { db: Kysely<DB> }`, built once in `wire({ db: () => new Kysely<DB>({ dialect }) })`; transactions through the recipe: `transaction(body)` (specified in the recipe spec; whether recipes ship at all is ⚑ D-14, open)
- `sql.Statement` → `` sql<User>`select * from ${sql.table('users')} where id = ${id}`.execute(db, { signal }) `` (Kysely `sql` tag), or the typed builder: `db.selectFrom('users').selectAll().where('id', '=', id)`

**Not our product area; write this instead** (`out-of-scope`, 1)

- `sql.SqlConnection` → `new Pool({ connectionString })` from `pg`, handed to the dialect: `new PostgresDialect({ pool })`

**Tooling** (`tooling`, 1)

- `sql.Migrator` → `npx drizzle-kit migrate`, or `await new Migrator({ db, provider }).migrateToLatest()` (Kysely) in a deploy script

**Still open; what you write today** (`open`, 1)

- `sql.SqlModel` → Q-C28-01. Today: five short ops over the query builder, grouped in a plain object: `const users = { insert, update, findById, remove }`

## Use these instead

- [kysely](https://www.npmjs.com/package/kysely): typed SQL query builder with a `sql` template tag, transactions, savepoints, plugins and a migrator. Fits because: promise API; `execute({ signal })` takes an `AbortSignal`; the transaction is a value (`trx`) you pass as the `db` dep; G2 plans the SQL recipe (`airlocks/sql.ts`); MIT.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): typed tables and queries in TypeScript, `db.transaction`, `sql` tag, `db.batch` on HTTP drivers. Fits because: promise API, tables are plain values, nested `tx.transaction` is a savepoint; G2 plans the SQL recipe (`airlocks/sql.ts`); Apache-2.0.
- [pg](https://www.npmjs.com/package/pg): PostgreSQL driver with a connection pool (`new Pool()`). Fits because: the pool, prepared statements and type parsers are the driver's job (Q-C10-02: rely on driver pools); errors carry the SQLSTATE in `err.code`; MIT.

## Notes and gaps

- Running example used by the rows: `deps: { db: Kysely<DB> }` (the Drizzle spelling is given where it differs), `class DbError extends NamedError('DbError')<{ cause: unknown }> {}` as in G2 section 4.2, `const toDbError = (cause: unknown) => new DbError({ cause })`, and a valibot row schema `const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() })` with `type User = z.output<typeof User>`. Any Standard Schema validator works the same way through `decode(schema)(input)`.
- Library spellings were checked against the installed type definitions of kysely 0.29.9 and drizzle-orm 0.45.4 (for example `execute({ signal })`, `startTransaction()`, `savepoint`, `sql.ref` / `sql.id` / `sql.lit` / `sql.raw` / `sql.join` / `sql.val`, `CamelCasePlugin`, `FileMigrationProvider`; Drizzle `sql.identifier` / `sql.raw` / `sql.join` / `sql.param`, `inArray`, `transaction(fn, { isolationLevel })`, `DrizzleQueryError.cause`, `casing`).
- Package fate (area `effect/unstable/sql`): not kept. Coherent with the decided area fates: http-api → recipe (C21), http → platform fetch + recipes (C22), observability → stock OTel SDK (C24), persistence → no package (C25), reactivity → out-of-scope (C26), schema extras → standard (C28).
- `MigratorFileSystem` is deliberately not re-exported by the upstream barrel (its dynamic `import()` upsets one bundler); it is converted as its own module in this batch.
- Target docs: a new page "SQL: bring a query builder" (naming pattern from C13/C14), with sections that name the upstream concepts: "Client and statements (upstream `SqlClient` / `Statement`)", "Transactions (upstream `withTransaction`)", "Database failures (upstream `SqlError`)", "Checked rows (upstream `SqlSchema`)", "Batched lookups (upstream `SqlResolver`)", "Repositories (upstream `SqlModel`)", "Migrations (upstream `Migrator`)", "Row streams (upstream `SqlStream`)". Cross-links: "Batching and caching", "Validation with Standard Schema", "Observability with OpenTelemetry".
- Open, recorded once here and referenced from the modules: Q-C29-01 (open): what do the SQL recipe (`airlocks/sql.ts`) export? G2 lists both packages but gives them no API. Assumed names used in this batch: `transaction(body, options?)` (runs an op with `deps.db` replaced by the transaction; commits on ok, rolls back on a typed failure, a defect or an abort, and returns the typed failure unchanged; a nested call is a savepoint) and `query(run)` (lifts one builder call into an `Op` with a `DbError` failure and forwards `signal`). Sub-questions: (a) are these two helpers the whole surface, or is the recipe a recipe page (same family as Q-C14-01, Q-C20-01, Q-C25-02; user-owned); (b) is there an after-commit hook (upstream `sql.afterCommit`), or is "code after `await transaction(...)`" the documented answer; (c) under which dep name does the handle live (assumed `db`). Working assumption: both helpers exist, no after-commit hook, dep name `db`.
- Open, recorded once here and referenced from `sql/SqlError`: Q-C29-02 (open): driver-error classification. Upstream sorts every driver error into eleven reasons (connection, authentication, authorization, syntax, unique violation, other constraint, deadlock, serialization, lock timeout, statement timeout, unknown), each with a retryable flag. Drizzle and Kysely pass driver errors through untouched. Should the SQL recipes ship a classifier, for example `dbFailure(cause)` returning a flat NamedError union (`UniqueViolation | ConstraintViolation | Deadlock | SerializationFailure | LockTimeout | StatementTimeout | DbUnavailable | DbError`) from SQLSTATE (pg), `errno` (mysql2) and `code` (SQLite), or do the docs show the three-line code check in the `airlock` mapper? If shipped: which tags, and one table per driver or one recipe per dialect? Working assumption: no classifier; the app declares the two or three tags it actually handles and maps everything else to `DbError`.
- Referenced, not re-asked: Q-C28-01 (model variants and repository route), Q-C26-03 (keyed invalidation hub vs topic composition, for `reactive` queries), Q-C25-02 (package-or-recipe, same family), Q-C10-02 (pool: rely on driver pools), Q-C11-02 and Q-C20-02 (batch options, grouping by deps), Q-C08-11 (encode direction), Q-C11-09 (schema-backed NamedError).
