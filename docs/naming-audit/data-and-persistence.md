# Naming audit: SQL, persistence, event log, reactivity, cluster

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

66 rows: keep 55, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 11, other owner decision 0, unclear 0. Kinds: same-name 5, rename 13, shape-change 32, merged 13, split 3.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/cluster/EntityResource

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-001 | [`EntityResource.EntityResource`](../migration/exports/effect/cluster/EntityResource.md#EntityResource) | `Lazy` handle: `lazy(build, { idleTtl })` (@better-effect/wire) | shape-change | 4 | no entities or sharding; a general build-once shared value with idle disposal replaces the cluster-only resource | N-C09-05, N-C10-04 | keep |  |
| DAT-002 | [`EntityResource.make`](../migration/exports/effect/cluster/EntityResource.md#make) | `lazy(() => use(resource(acquire, release)), { idleTtl })` | shape-change | 4 | `make` becomes a bare-noun handle factory (C1); not tied to cluster entities | N-C09-05, N-C10-04, DL-58 | keep |  |

## effect/cluster/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-003 | [`index.EntityResource`](../migration/exports/effect/cluster/index.md#EntityResource) | `Lazy` handle: `lazy(build, { idleTtl })` (@better-effect/wire) | shape-change | 4 | no entities or sharding; a general build-once shared value with idle disposal replaces the cluster-only resource | N-C09-05, N-C10-04 | keep |  |
| DAT-004 | [`index.TestRunner`](../migration/exports/effect/cluster/index.md#TestRunner) | `fakeDeps({ … })` (@better-effect/test) | shape-change | 4 | no runner to swap; handlers are ops, tested by passing fake deps to `run` |  | keep |  |

## effect/cluster/ShardingConfig

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-005 | [`ShardingConfig.config`](../migration/exports/effect/cluster/ShardingConfig.md#config) | `config(schema, source)` (@better-effect/config) | shape-change | 2 | keeps Effect's word `config`; the description is a Standard Schema instead of a Config value |  | keep |  |
| DAT-006 | [`ShardingConfig.configFromEnv`](../migration/exports/effect/cluster/ShardingConfig.md#configFromEnv) | `config(schema, envSource(env, { constantCase: true }))` | shape-change | 4 | reading the environment is a source argument (bare-noun `envSource`, C1) instead of a dedicated function | DL-58 | keep |  |

## effect/cluster/TestRunner

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-007 | [`TestRunner.layer`](../migration/exports/effect/cluster/TestRunner.md#layer) | `fakeDeps({ … })` (@better-effect/test) | shape-change | 4 | Layer is banned vocabulary; tests pass fake deps to `run` instead of a test layer | CC-08 | keep |  |

## effect/eventlog/Event

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-008 | [`Event.Error`](../migration/exports/effect/eventlog/Event.md#Error) | `ErrorOf<O>` type | merged | 4 | a flat `Error` type would shadow the global `Error`; one op-level helper replaces the per-module ones | N-C08-03 | keep |  |
| DAT-009 | [`Event.Success`](../migration/exports/effect/eventlog/Event.md#Success) | `ValueOf<O>` type | merged | 4 | flat export needs a qualified name; `Value` matches the `value` field of `Ok` (no third word for success) | N-C08-03 | keep |  |
| DAT-010 | [`Event.SuccessWithTag`](../migration/exports/effect/eventlog/Event.md#SuccessWithTag) | `ValueOf<(typeof handlers)[K]>` | merged | 4 | no tag-indexed helper: index the handler map, then the generic `ValueOf` | N-C08-03 | keep |  |
| DAT-011 | [`Event.ErrorWithTag`](../migration/exports/effect/eventlog/Event.md#ErrorWithTag) | `ErrorOf<(typeof handlers)[K]>` | merged | 4 | no tag-indexed helper: index the handler map, then the generic `ErrorOf` | N-C08-03 | keep |  |

## effect/eventlog/EventJournal

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-012 | [`EventJournal.EventJournalError`](../migration/exports/effect/eventlog/EventJournal.md#EventJournalError) | app-defined `JournalError` (`NamedError`) | rename | 4 | example drops the `Event` prefix with no stated reason; Effect's name is readable and means the same | DL-58 | **revert (decided Q51)** | name the example class `EventJournalError` |

## effect/eventlog/EventLogMessage

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-013 | [`EventLogMessage.EventLogProtocolError`](../migration/exports/effect/eventlog/EventLogMessage.md#EventLogProtocolError) | app-defined `ProtocolError` (`NamedError`) | rename | 4 | prefix dropped with no reason; bare `ProtocolError` is vaguer than Effect's name | Q-C11-09 | **revert (decided Q51)** | name the example class `EventLogProtocolError` |

## effect/eventlog/EventLogRemote

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-014 | [`EventLogRemote.EventLogRemoteError`](../migration/exports/effect/eventlog/EventLogRemote.md#EventLogRemoteError) | app-defined `RemoteError` (`NamedError`) | rename | 4 | prefix dropped with no reason; Effect's name is readable and means the same |  | **revert (decided Q51)** | name the example class `EventLogRemoteError` |

## effect/eventlog/EventLogServerEncrypted

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-015 | [`EventLogServerEncrypted.CompactionNotFound`](../migration/exports/effect/eventlog/EventLogServerEncrypted.md#CompactionNotFound) | app-defined `CompactionNotFound` (`NamedError`) | same-name | 2 | same name and meaning; `name` replaces `_tag` (C4) | DL-58 | keep |  |
| DAT-016 | [`EventLogServerEncrypted.CompactionInvalidRequest`](../migration/exports/effect/eventlog/EventLogServerEncrypted.md#CompactionInvalidRequest) | app-defined `CompactionInvalidRequest` (`NamedError`) | same-name | 2 | same name and meaning; `name` replaces `_tag` (C4) | DL-58 | keep |  |
| DAT-017 | [`EventLogServerEncrypted.CompactionRollbackError`](../migration/exports/effect/eventlog/EventLogServerEncrypted.md#CompactionRollbackError) | app-defined `CompactionRollbackError` (`NamedError`) | same-name | 2 | same name and meaning; `name` replaces `_tag` (C4) | DL-58 | keep |  |

## effect/eventlog/EventLogServerUnencrypted

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-018 | [`EventLogServerUnencrypted.EventLogServerStoreError`](../migration/exports/effect/eventlog/EventLogServerUnencrypted.md#EventLogServerStoreError) | app-defined `StoreError` (`NamedError`) | rename | 4 | prefix dropped with no reason; `StoreError` is also the example name for `PersistenceError` with other fields |  | **revert (decided Q51)** | name the example class `EventLogServerStoreError` |
| DAT-019 | [`EventLogServerUnencrypted.EventLogServerAuthError`](../migration/exports/effect/eventlog/EventLogServerUnencrypted.md#EventLogServerAuthError) | app-defined `AuthError` (`NamedError`) | rename | 4 | prefix dropped with no reason; Effect's name is readable and means the same |  | **revert (decided Q51)** | name the example class `EventLogServerAuthError` |

## effect/eventlog/EventLogSessionAuth

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-020 | [`EventLogSessionAuth.EventLogSessionAuthError`](../migration/exports/effect/eventlog/EventLogSessionAuth.md#EventLogSessionAuthError) | app-defined `SessionAuthError` (`NamedError`) | rename | 4 | prefix dropped with no reason; Effect's name is readable and means the same |  | **revert (decided Q51)** | name the example class `EventLogSessionAuthError` |

## effect/persistence/KeyValueStore

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-021 | [`KeyValueStore.KeyValueStoreError`](../migration/exports/effect/persistence/KeyValueStore.md#KeyValueStoreError) | app-defined `KvError` (`NamedError`) via `airlock({ classify })` | rename | 4 | `Kv` is an abbreviation outside the C2 list (ms, op, deps, db); Effect's name is readable | DL-58, CC-08 | **revert (decided Q51)** | name the example class `KeyValueStoreError` |
| DAT-022 | [`KeyValueStore.SchemaStore`](../migration/exports/effect/persistence/KeyValueStore.md#SchemaStore) | plain port + `decode(schema)` (@better-effect/schema) | shape-change | 2 | no store wrapper; the op decodes what the port returns, keeping Effect Schema's verb `decode` |  | keep |  |
| DAT-023 | [`KeyValueStore.toSchemaStore`](../migration/exports/effect/persistence/KeyValueStore.md#toSchemaStore) | `decode(schema)` with `JSON.parse` / `JSON.stringify` | shape-change | 1 | no conversion function; platform JSON plus a Standard Schema decode | Q-C08-11 | keep |  |

## effect/persistence/Persistable

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-024 | [`Persistable.Error`](../migration/exports/effect/persistence/Persistable.md#Error) | `ErrorOf<typeof op>` type | merged | 4 | a flat `Error` type would shadow the global `Error`; one op-level helper | N-C08-03 | keep |  |
| DAT-025 | [`Persistable.TimeToLiveFn`](../migration/exports/effect/persistence/Persistable.md#TimeToLiveFn) | option `ttl` on `memo` (@better-effect/cache) | shape-change | 4 | the function type becomes an option of `memo`; TTL is the usual initialism | B-02 | keep |  |
| DAT-026 | [`Persistable.deserializeExit`](../migration/exports/effect/persistence/Persistable.md#deserializeExit) | `decode(schema)` + `run`, failure treated as a miss | shape-change | 4 | Exit is banned vocabulary; a stored entry decodes to a `Result` | DL-27, CC-08 | keep |  |

## effect/persistence/PersistedQueue

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-027 | [`PersistedQueue.layerStoreMemory`](../migration/exports/effect/persistence/PersistedQueue.md#layerStoreMemory) | `channel({ capacity })` (@better-effect/sync) or `fakeDeps` | split | 3 | Layer is banned; an in-process queue is a Rust-style `channel`, tests use fake deps | CC-08 | keep |  |

## effect/persistence/Persistence

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-028 | [`Persistence.PersistenceError`](../migration/exports/effect/persistence/Persistence.md#PersistenceError) | app-defined `StoreError` (`NamedError`) via `airlock({ classify })` | rename | 4 | Effect's name is readable and means the same; `StoreError` also names another example |  | **revert (decided Q51)** | name the example class `PersistenceError` |
| DAT-029 | [`Persistence.PersistenceStore`](../migration/exports/effect/persistence/Persistence.md#PersistenceStore) | plain `deps` port (`get` / `set` / `getMany`) + `decode` | shape-change | 4 | no store service; the app owns a port keyed by string |  | keep |  |

## effect/reactivity/AsyncResult

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-030 | [`AsyncResult.fromExit`](../migration/exports/effect/reactivity/AsyncResult.md#fromExit) | `settle(op)` outcome spread into an app state | shape-change | 1 | Exit is banned; `settle` follows the platform `Promise.allSettled` word | DL-27, CC-08 | keep |  |
| DAT-031 | [`AsyncResult.fromExitWithPrevious`](../migration/exports/effect/reactivity/AsyncResult.md#fromExitWithPrevious) | `settle(op)` outcome spread into an app state, with `previous` | shape-change | 1 | Exit is banned; `settle` follows the platform `Promise.allSettled` word | DL-27, CC-08 | keep |  |
| DAT-032 | [`AsyncResult.toExit`](../migration/exports/effect/reactivity/AsyncResult.md#toExit) | `ok` / `err` → `Result` | shape-change | 3 | Exit is banned vocabulary; Rust `Result` with `ok` / `err` | CC-08 | keep |  |

## effect/reactivity/Reactivity

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-033 | [`Reactivity.mutation`](../migration/exports/effect/reactivity/Reactivity.md#mutation) | `use(op)` then `topic.tryPublish(key)` (@better-effect/sync) | shape-change | 4 | no reactivity registry; invalidation is a plain topic publish (`try` prefix PC-031) | N-C10-02, PC-031 | keep |  |
| DAT-034 | [`Reactivity.query`](../migration/exports/effect/reactivity/Reactivity.md#query) | async generator over `topic.subscribe()` | shape-change | 1 | a live query is an `AsyncIterable`, the platform shape | N-C10-02, Q-C26-03 | keep |  |
| DAT-035 | [`Reactivity.stream`](../migration/exports/effect/reactivity/Reactivity.md#stream) | `AsyncIterable` (`for await`) | shape-change | 1 | the live query is already an `AsyncIterable`; no separate stream form | N-C10-02 | keep |  |
| DAT-036 | [`Reactivity.invalidate`](../migration/exports/effect/reactivity/Reactivity.md#invalidate) | `topic.tryPublish(key)` | shape-change | 4 | no invalidation API exists; a generic topic publish replaces it (`try` prefix PC-031) | N-C10-02, PC-031 | keep |  |

## effect/sql/Migrator

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-037 | [`Migrator.MigrationError`](../migration/exports/effect/sql/Migrator.md#MigrationError) | app-defined `MigrationFailed` (`NamedError`) | rename | 4 | Effect's name is readable and means the same; no stated reason for the `Failed` form |  | **revert (decided Q51)** | name the example class `MigrationError` |

## effect/sql/SqlError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-038 | [`SqlError.ConnectionError`](../migration/exports/effect/sql/SqlError.md#ConnectionError) | `ConnectionFailed` (SQL recipe) | rename | 4 | avoids colliding with driver classes named `ConnectionError` imported in the same recipe file | D-57 | keep |  |
| DAT-039 | [`SqlError.AuthenticationError`](../migration/exports/effect/sql/SqlError.md#AuthenticationError) | catch-all `DbError` (SQL recipe) | merged | 4 | bad credentials are a deployment fault, not a separate tag; they land in the catch-all | D-57, DL-27 | keep |  |
| DAT-040 | [`SqlError.AuthorizationError`](../migration/exports/effect/sql/SqlError.md#AuthorizationError) | catch-all `DbError` (SQL recipe) | merged | 4 | no separate tag; branch on the driver code kept on `DbError` | D-57 | keep |  |
| DAT-041 | [`SqlError.SqlSyntaxError`](../migration/exports/effect/sql/SqlError.md#SqlSyntaxError) | catch-all `DbError` (SQL recipe) | merged | 4 | syntax errors are typed failures in the catch-all, no separate tag | D-57 | keep |  |
| DAT-042 | [`SqlError.UniqueViolation`](../migration/exports/effect/sql/SqlError.md#UniqueViolation) | `UniqueViolation` (SQL recipe) | same-name | 2 | same name and meaning (also the Postgres condition name) | D-57 | keep |  |
| DAT-043 | [`SqlError.ConstraintError`](../migration/exports/effect/sql/SqlError.md#ConstraintError) | `ConstraintViolation` (SQL recipe) | rename | 4 | `ConstraintError` is a DOMException name (IndexedDB); pairs with `UniqueViolation` | D-57 | keep |  |
| DAT-044 | [`SqlError.DeadlockError`](../migration/exports/effect/sql/SqlError.md#DeadlockError) | `Deadlock` (SQL recipe) | rename | 4 | only the `Error` suffix dropped, no stated reason; Effect's name is readable and means the same | D-57 | **revert (decided Q51)** | use `DeadlockError` in the SQL recipe |
| DAT-045 | [`SqlError.SerializationError`](../migration/exports/effect/sql/SqlError.md#SerializationError) | `SerializationError` (SQL recipe) with `code: '40001'` and `cause` | same-name | 2 | owner Q76: Effect's class name (Q51 pattern); `XxxFailure` names only unions (Q73a); the SQLSTATE stays as the raw `code` | D-57, Q76 | **revert to SerializationError (decided Q76)** | rename `SerializationFailure` → `SerializationError`, no alias (Q23); follow-up [#732](https://github.com/better-effect/effect/issues/732) |
| DAT-046 | [`SqlError.LockTimeoutError`](../migration/exports/effect/sql/SqlError.md#LockTimeoutError) | `DbTimeout` (SQL recipe) | merged | 4 | lock and statement timeouts share one tag; `TimeoutError` is taken by DOMException and core | D-57, CC-06 | keep |  |
| DAT-047 | [`SqlError.StatementTimeoutError`](../migration/exports/effect/sql/SqlError.md#StatementTimeoutError) | `DbTimeout` (SQL recipe) | merged | 4 | lock and statement timeouts share one tag; `TimeoutError` is taken by DOMException and core | D-57, CC-06, Q-C08-01 | keep |  |
| DAT-048 | [`SqlError.UnknownError`](../migration/exports/effect/sql/SqlError.md#UnknownError) | catch-all `DbError` (SQL recipe) | rename | 4 | `UnknownError` is a DOMException name; the classifier's catch-all | D-57 | keep |  |
| DAT-049 | [`SqlError.isSqlError`](../migration/exports/effect/sql/SqlError.md#isSqlError) | `instanceof` / `error.name` check | shape-change | 1 | platform `instanceof` and `name` instead of a guard function |  | keep |  |

## effect/sql/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-050 | [`index.SqlError`](../migration/exports/effect/sql/index.md#SqlError) | flat tags + catch-all `DbError` (union `DbFailure`) | split | 4 | the wrapper with a reason becomes flat tags; the catch-all leaf is not named like Effect's umbrella | D-57, Q-C29-02, DL-16 | keep |  |
| DAT-051 | [`index.SqlResolver`](../migration/exports/effect/sql/index.md#SqlResolver) | `batch(loader)` (@better-effect/cache) | shape-change | 4 | "resolver" is Effect's request-model word; batching is a generic loader, not SQL-only |  | keep |  |
| DAT-052 | [`index.SqlSchema`](../migration/exports/effect/sql/index.md#SqlSchema) | `decode(schema)(rows)` (@better-effect/schema) | shape-change | 2 | keeps Effect Schema's verb `decode`; no SQL-specific module |  | keep |  |

## sql/clickhouse/ClickhouseClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-053 | [`ClickhouseClient.layerConfig`](../migration/exports/sql/clickhouse/ClickhouseClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/libsql/LibsqlClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-054 | [`LibsqlClient.layerConfig`](../migration/exports/sql/libsql/LibsqlClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/mssql/MssqlClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-055 | [`MssqlClient.layerConfig`](../migration/exports/sql/mssql/MssqlClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/mysql2/MysqlClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-056 | [`MysqlClient.layerConfig`](../migration/exports/sql/mysql2/MysqlClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/pg/PgAuth

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-057 | [`PgAuth.AuthError`](../migration/exports/sql/pg/PgAuth.md#AuthError) | catch-all `DbError` via `toDbFailure` | merged | 4 | a rejected login is not a separate tag; it lands in the catch-all | D-57, Q-C29-02 | keep |  |

## sql/pg/PgClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-058 | [`PgClient.layerConfig`](../migration/exports/sql/pg/PgClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/pg/PgProtocol

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-059 | [`PgProtocol.ParseError`](../migration/exports/sql/pg/PgProtocol.md#ParseError) | catch-all `DbError` via `toDbFailure` | merged | 4 | protocol faults land in the catch-all; `ParseError` stays the schema failure name | D-57 | keep |  |
| DAT-060 | [`PgProtocol.EncodeError`](../migration/exports/sql/pg/PgProtocol.md#EncodeError) | catch-all `DbError` via `toDbFailure` | merged | 4 | encoding faults land in the catch-all; validate input before the call | D-57 | keep |  |

## sql/pg/PgTypes

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-061 | [`PgTypes.CodecError`](../migration/exports/sql/pg/PgTypes.md#CodecError) | `DbError` (driver) or schema `ParseError` (row decode) | split | 4 | driver rejections and row-shape checks are different failures | D-57 | keep |  |

## sql/pglite/PgliteClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-062 | [`PgliteClient.layerConfig`](../migration/exports/sql/pglite/PgliteClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/sqlite-bun/SqliteClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-063 | [`SqliteClient.layerConfig`](../migration/exports/sql/sqlite-bun/SqliteClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/sqlite-node/SqliteClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-064 | [`SqliteClient.layerConfig`](../migration/exports/sql/sqlite-node/SqliteClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/sqlite-react-native/SqliteClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-065 | [`SqliteClient.layerConfig`](../migration/exports/sql/sqlite-react-native/SqliteClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

## sql/sqlite-wasm/SqliteClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DAT-066 | [`SqliteClient.layerConfig`](../migration/exports/sql/sqlite-wasm/SqliteClient.md#layerConfig) | `config(schema, envSource())` read once, passed to `wire({ … })` | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the composition root and become plain arguments | CC-08 | keep |  |

Inconsistencies found while auditing this group: 10, listed under "data-and-persistence" in the [inconsistency files](README.md#inconsistencies).
